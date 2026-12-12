import type { ServerWebSocket } from "bun";
import { createHash } from "crypto";

import homepage from "../index.html";

function requiredEnv(name: string): string {
  const value = Bun.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

const GOOGLE_CLIENT_ID = requiredEnv("GOOGLE_CLIENT_ID");
const GOOGLE_CLIENT_SECRET = requiredEnv("GOOGLE_CLIENT_SECRET");
const GOOGLE_REDIRECT_URI = requiredEnv("GOOGLE_REDIRECT_URI");

const DEFAULT_REQUEST_TIMEOUT_MS = 3 * 60 * 1000;

type SocketData = { hash: string; role: "device" | "phone" };

const devices = new Map<string, ServerWebSocket<SocketData>>();
const phones = new Map<string, ServerWebSocket<SocketData>>();

interface WebRequestMessage {
  type: "web.request_json";
  method: string;
  url: string;
  data: unknown;
  req_id: unknown;
  headers?: Record<string, string>;
  timeout?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isWebRequestMessage(value: unknown): value is WebRequestMessage {
  if (!isRecord(value) || value.type !== "web.request_json") return false;
  if (
    typeof value.method !== "string" ||
    typeof value.url !== "string" ||
    !("req_id" in value) ||
    value.req_id === undefined ||
    value.req_id === null
  )
    return false;
  if (value.headers !== undefined) {
    if (!isRecord(value.headers)) return false;
    if (
      !Object.values(value.headers).every(
        (header) => typeof header === "string",
      )
    )
      return false;
  }
  if (
    value.timeout !== undefined &&
    (typeof value.timeout !== "number" ||
      !Number.isFinite(value.timeout) ||
      value.timeout <= 0)
  )
    return false;
  return true;
}

function safeSend(
  socket: ServerWebSocket<SocketData> | undefined,
  payload: unknown,
): boolean {
  if (!socket) return false;
  try {
    socket.send(JSON.stringify(payload));
    return true;
  } catch (error) {
    console.warn("Failed to send WebSocket message", error);
    return false;
  }
}

async function licenseResponse(): Promise<Response> {
  return new Response(
    await Bun.file(new URL("../LICENSE", import.meta.url)).text(),
  );
}

function publicAssetResponse(
  file: string,
  contentType: string,
  cacheControl = "public, max-age=86400",
): () => Response {
  return () =>
    new Response(Bun.file(new URL(file, import.meta.url)), {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": cacheControl,
      },
    });
}

async function executeWebRequest(
  socket: ServerWebSocket<SocketData>,
  message: WebRequestMessage,
): Promise<void> {
  try {
    let requestUrl = new URL(message.url);
    let body =
      message.data === undefined ? undefined : JSON.stringify(message.data);

    if (requestUrl.origin.endsWith(".googleapis.com")) {
      requestUrl = new URL(
        requestUrl
          .toString()
          .replace("__CLIENT_ID", GOOGLE_CLIENT_ID)
          .replace("__CLIENT_SECRET", GOOGLE_CLIENT_SECRET)
          .replace("__REDIRECT_URI", GOOGLE_REDIRECT_URI),
      );
      body = body
        ?.replace("__CLIENT_ID", GOOGLE_CLIENT_ID)
        .replace("__CLIENT_SECRET", GOOGLE_CLIENT_SECRET)
        .replace("__REDIRECT_URI", GOOGLE_REDIRECT_URI);
    }

    console.log(`Request: ${message.method} ${requestUrl}`);
    const timeoutMs = message.timeout ?? DEFAULT_REQUEST_TIMEOUT_MS;
    const response = await fetch(requestUrl, {
      method: message.method,
      body,
      headers: message.headers,
      signal: AbortSignal.timeout(timeoutMs),
    });

    let data: unknown;
    const contentType = response.headers.get("content-type");
    if (contentType?.includes("application/json")) {
      data = await response.json();
    } else {
      data = await response.text();
    }

    safeSend(socket, {
      status: response.status,
      data,
      res_req_id: message.req_id,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Request failed";
    safeSend(socket, {
      status: 0,
      error: reason,
      res_req_id: message.req_id,
    });
  }
}

const server = Bun.serve({
  port: Number(process.env.PORT || 3000),
  routes: {
    "/": homepage,
    "/pair": homepage,
    "/LICENSE": licenseResponse,
    "/manifest.webmanifest": publicAssetResponse(
      "../public/manifest.webmanifest",
      "application/manifest+json; charset=utf-8",
    ),
    "/service-worker.js": publicAssetResponse(
      "../public/service-worker.js",
      "text/javascript; charset=utf-8",
      "no-cache",
    ),
    "/icons/frame.svg": publicAssetResponse(
      "../public/icons/frame.svg",
      "image/svg+xml",
    ),
    "/icons/frame-192.png": publicAssetResponse(
      "../public/icons/frame-192.png",
      "image/png",
    ),
    "/icons/frame-512.png": publicAssetResponse(
      "../public/icons/frame-512.png",
      "image/png",
    ),
  },
  async fetch(request, server) {
    const url = new URL(request.url);

    if (url.pathname === "/api/socket") {
      const key = url.searchParams.get("key") || "";
      const role = url.searchParams.get("role");
      if (
        key.length < 24 ||
        key.length > 256 ||
        (role !== "device" && role !== "phone")
      ) {
        return new Response("Invalid websocket credentials", { status: 401 });
      }
      const data: SocketData = { hash: hash(key), role };
      if (server.upgrade(request, { data })) return undefined;
      return new Response("WebSocket upgrade required", { status: 426 });
    }

    // TODO: better validation
    if (url.pathname === "/oauth/google/callback") {
      const state = url.searchParams.get("state");
      const code = url.searchParams.get("code");
      if (!state || !code) {
        return new Response("Missing OAuth callback parameters", {
          status: 400,
        });
      }
      const device = devices.get(hash(state));
      if (device) {
        device.send(
          JSON.stringify({
            type: "google.account.authorization_code",
            code,
          }),
        );
      }
      return Response.redirect(`/?key=${encodeURIComponent(state)}`);
    }

    console.log(
      `[404 NOT FOUND] ${request.method} ${new URL(request.url).pathname}`,
    );
    return Response.json(
      { error: "not_found" },
      {
        status: 404,
      },
    );
  },
  websocket: {
    data: {} as SocketData,
    open(socket) {
      console.log("Connection", socket.data);
      if (socket.data.role === "device") {
        const previous = devices.get(socket.data.hash);
        previous?.close(4001, "replaced by a newer connection");
        devices.set(socket.data.hash, socket);
        socket.subscribe(socket.data.hash);
        phones
          .get(socket.data.hash)
          ?.send(JSON.stringify({ type: "device_connected" }));
      } else if (socket.data.role === "phone") {
        const previous = phones.get(socket.data.hash);
        previous?.close(4001, "replaced by a newer connection");
        phones.set(socket.data.hash, socket);
        socket.subscribe(socket.data.hash);
        const device = devices.get(socket.data.hash);
        if (device) {
          device.send(JSON.stringify({ type: "phone_connected" }));
          socket.send(JSON.stringify({ type: "device_already_connected" }));
        }
      }
    },
    message(socket, msg) {
      let message: unknown;
      try {
        message = JSON.parse(msg.toString());
      } catch {
        console.warn("Received invalid JSON over WebSocket");
        return;
      }
      console.log("Message", socket.data, message);
      if (socket.data.role === "device") {
        // Handle specific cases
        if (
          isRecord(message) &&
          "type" in message &&
          typeof message.type === "string"
        ) {
          switch (message.type) {
            case "web.request_json":
              if (isWebRequestMessage(message)) {
                void executeWebRequest(socket, message);
              } else {
                console.warn("Invalid web.request_json message", message);
                if (message.req_id !== undefined && message.req_id !== null) {
                  safeSend(socket, {
                    status: 0,
                    error: "Invalid web.request_json message",
                    res_req_id: message.req_id,
                  });
                }
              }
              return; // don't relay
          }
        }

        const phone = phones.get(socket.data.hash);
        if (!safeSend(phone, message)) {
          if (
            isRecord(message) &&
            message.req_id !== undefined &&
            message.req_id !== null
          ) {
            safeSend(socket, {
              res_req_id: message.req_id,
              error: "Phone is not connected",
            });
          }
        }
      } else if (socket.data.role === "phone") {
        const device = devices.get(socket.data.hash);
        if (!safeSend(device, message)) {
          if (
            isRecord(message) &&
            message.req_id !== undefined &&
            message.req_id !== null
          ) {
            safeSend(socket, {
              res_req_id: message.req_id,
              error: "Device is not connected",
            });
          }
        }
      }
    },
    close(socket) {
      console.log("Disconnection", socket.data);
      if (
        socket.data.role === "device" &&
        devices.get(socket.data.hash) === socket
      ) {
        devices.delete(socket.data.hash);
        socket.unsubscribe(socket.data.hash);
        phones
          .get(socket.data.hash)
          ?.send(JSON.stringify({ type: "device_disconnected" }));
      } else if (
        socket.data.role === "phone" &&
        phones.get(socket.data.hash) === socket
      ) {
        phones.delete(socket.data.hash);
        socket.unsubscribe(socket.data.hash);
        devices
          .get(socket.data.hash)
          ?.send(JSON.stringify({ type: "phone_disconnected" }));
      }
    },
  },
});

function hash(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}

export default server;
