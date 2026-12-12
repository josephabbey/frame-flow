import { Store } from "@/store";

import { AsyncEvent } from "../utils";

const params = new URLSearchParams(
  typeof location !== "undefined" ? location.search : "",
);
export let FLOW_KEY = params.get("key");

export const DEFAULT_REQUEST_TIMEOUT_MS = 3 * 60 * 1000;

let reqId = 0;

export type FlowMessage = { type: string } & Record<string, unknown>;

export class FlowRequestError extends Error {
  readonly payload?: Record<string, unknown>;

  constructor(message: string, payload?: Record<string, unknown>) {
    super(message);
    this.name = "FlowRequestError";
    this.payload = payload;
  }
}

export class FlowRequestTimeoutError extends FlowRequestError {
  constructor(message: string) {
    super(message);
    this.name = "FlowRequestTimeoutError";
  }
}

function isRecord(message: unknown): message is Record<string, unknown> {
  return typeof message === "object" && message !== null;
}

function isFlowMessage(
  message: Record<string, unknown>,
): message is FlowMessage {
  return typeof message.type === "string";
}

function extractErrorMessage(message: Record<string, unknown>): string {
  const error = message.error;
  if (isRecord(error) && typeof error.message === "string") {
    return error.message.trim() || "Flow request failed";
  }
  if (typeof error === "string") {
    return error.trim() || "Flow request failed";
  }
  return error !== undefined && error !== null
    ? String(error)
    : "Flow request failed";
}

type RegisteredCallback = (payload: FlowMessage) => void | Promise<void>;

interface OutstandingRequest {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
  timeout: ReturnType<typeof setTimeout>;
}

const keys = new Store<string[]>("keys", []);

export class FlowClient {
  private _connection: WebSocket | null = null;
  private _connectionKey = "";
  flowConnected = new AsyncEvent();
  deviceConnected = new AsyncEvent();

  private registeredListeners: Record<string, RegisteredCallback> = {};
  private outstandingReqs: Record<number, OutstandingRequest> = {};

  // Reconnect-with-backoff state for the phone client. The frame may
  // temporarily drop its Wi-Fi, and the server replaces the previous
  // socket for a key when a newer one connects.
  private _reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private _reconnectAttempts = 0;

  websocketUrl(): URL {
    if (!FLOW_KEY) throw new Error("Missing flow key");
    const baseHref =
      typeof window !== "undefined"
        ? window.location.href
        : "http://localhost:3000/";
    const url = new URL("/api/socket", baseHref);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("role", "phone");
    url.searchParams.set("key", FLOW_KEY);
    return url;
  }

  private _rejectOutstandingReqs(error: Error): void {
    for (const [reqIdVal, request] of Object.entries(this.outstandingReqs)) {
      clearTimeout(request.timeout);
      delete this.outstandingReqs[Number(reqIdVal)];
      request.reject(error);
    }
  }

  connect(): void {
    if (!FLOW_KEY) return;
    if (
      this._connection &&
      this._connectionKey === FLOW_KEY &&
      this._connection.readyState < WebSocket.CLOSING
    )
      return;
    // Close any old socket explicitly; its close event must not trigger
    // a reconnect because we are about to open a replacement.
    const old = this._connection;
    if (old) {
      this._rejectOutstandingReqs(
        new FlowRequestError("Flow connection replaced"),
      );
      old.close();
    }
    this.deviceConnected.clear();
    this.flowConnected.clear();
    this._connection = null;
    const socket = new WebSocket(this.websocketUrl());
    this._connection = socket;
    this._connectionKey = FLOW_KEY;
    socket.addEventListener("message", (event) => this._handleMessage(event));
    socket.addEventListener("open", () => {
      this.flowConnected.set();
      // A successful (re)connect resets backoff.
      this._reconnectAttempts = 0;
      this._reconnectTimeout = null;
    });
    socket.addEventListener("close", (event) => {
      // Ignore closures from sockets superseded locally by a newer connection.
      if (this._connection !== socket) return;
      this.deviceConnected.clear();
      this.flowConnected.clear();
      this._connection = null;
      console.warn(`Flow socket closed (${event.code}): ${event.reason}`);
      this._rejectOutstandingReqs(
        new FlowRequestError("Flow connection closed"),
      );
      if (event.code === 4001) return;
      this._scheduleReconnect();
    });
  }

  private _scheduleReconnect() {
    const delay = Math.min(1000 * 2 ** this._reconnectAttempts, 5_000);
    console.info(`Flow: reconnecting in ${delay}ms`);
    this._reconnectTimeout = setTimeout(() => {
      this._reconnectAttempts += 1;
      this.connect();
    }, delay);
  }

  register(msgType: string, callback: RegisteredCallback): () => void {
    this.registeredListeners[msgType] = callback;
    console.info(`New flow registered: ${msgType}`);
    return () => {
      delete this.registeredListeners[msgType];
    };
  }

  async sendJsonNow(payload: Record<string, unknown>): Promise<void> {
    if (!this._connection || this._connection.readyState !== WebSocket.OPEN) {
      throw new Error("WebSocket is not connected");
    }
    this._connection.send(JSON.stringify(payload));
  }

  async sendJson(payload: Record<string, unknown>): Promise<void> {
    await this.flowConnected.wait();
    await this.sendJsonNow(payload);
  }

  async sendMessage(
    messageType: string,
    fields: Record<string, unknown> = {},
  ): Promise<void> {
    return this.sendJson({ type: messageType, ...fields });
  }

  async sendJsonRequestNow(
    payload: Record<string, unknown>,
    timeoutMs: number = DEFAULT_REQUEST_TIMEOUT_MS,
  ): Promise<unknown> {
    if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
      throw new RangeError(
        "Request timeout must be a non-negative finite number",
      );
    }
    if (!this._connection || this._connection.readyState !== WebSocket.OPEN) {
      throw new Error("WebSocket is not connected");
    }
    const p = { ...payload };
    const requestId = ++reqId;
    p.req_id = requestId;
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    const timeout = setTimeout(() => {
      const request = this.outstandingReqs[requestId];
      if (request) {
        delete this.outstandingReqs[requestId];
        request.reject(
          new FlowRequestTimeoutError(
            `Flow request ${typeof p.type === "string" ? p.type : String(requestId)} timed out`,
          ),
        );
      }
    }, timeoutMs);
    this.outstandingReqs[requestId] = { resolve, reject, timeout };
    try {
      this._connection.send(JSON.stringify(p));
    } catch (error) {
      clearTimeout(timeout);
      delete this.outstandingReqs[requestId];
      throw error;
    }
    return promise;
  }

  private async _waitForConnection(
    timeoutMs: number,
    messageType?: unknown,
  ): Promise<void> {
    if (this.flowConnected.isSet()) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.flowConnected.wait(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(
              new FlowRequestTimeoutError(
                `Flow request ${typeof messageType === "string" ? messageType : "unknown"} timed out waiting for connection`,
              ),
            );
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  async sendJsonRequest<T = unknown>(
    payload: Record<string, unknown>,
    timeoutMs: number = DEFAULT_REQUEST_TIMEOUT_MS,
  ): Promise<T> {
    if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
      throw new RangeError(
        "Request timeout must be a non-negative finite number",
      );
    }
    const deadline = Date.now() + timeoutMs;
    await this._waitForConnection(timeoutMs, payload.type);
    const remainingMs = Math.max(0, deadline - Date.now());
    return (await this.sendJsonRequestNow(payload, remainingMs)) as T;
  }

  async sendMessageRequest<T = unknown>(
    messageType: string,
    fields: Record<string, unknown> = {},
    timeoutMs: number = DEFAULT_REQUEST_TIMEOUT_MS,
  ): Promise<T> {
    return this.sendJsonRequest<T>(
      {
        type: messageType,
        ...fields,
      },
      timeoutMs,
    );
  }

  private _handleMessage(event: MessageEvent): void {
    let message: unknown;
    try {
      message = JSON.parse(String(event.data));
    } catch {
      return;
    }
    console.log(message);
    if (!isRecord(message)) return;

    const responseId = message.res_req_id;
    if (
      typeof responseId === "number" &&
      Number.isSafeInteger(responseId) &&
      this.outstandingReqs[responseId]
    ) {
      const { resolve, reject, timeout } = this.outstandingReqs[responseId];
      clearTimeout(timeout);
      delete this.outstandingReqs[responseId];
      if (message.error !== undefined && message.error !== null) {
        reject(new FlowRequestError(extractErrorMessage(message), message));
      } else {
        resolve(message);
      }
      return;
    }

    if (!isFlowMessage(message)) return;

    const msgType = message.type;
    if (msgType === "device_connected") {
      console.log("Device Connected");
      this.deviceConnected.set();
      this.sendMessage("phone_already_connected");
      if (FLOW_KEY && !keys.value.includes(FLOW_KEY)) {
        keys.value = [...new Set([...keys.value, FLOW_KEY])];
      }
      return;
    }

    if (msgType === "device_already_connected") {
      console.log("Device Connected");
      this.deviceConnected.set();
      if (FLOW_KEY && !keys.value.includes(FLOW_KEY)) {
        keys.value = [...new Set([...keys.value, FLOW_KEY])];
      }
      return;
    }

    if (msgType === "device_disconnected") {
      console.log("Device Disconnected");
      this.deviceConnected.clear();
      this._rejectOutstandingReqs(new FlowRequestError("Device disconnected"));
      return;
    }

    const callback = this.registeredListeners[msgType];
    if (callback) {
      try {
        const ret = callback(message);
        if (ret && typeof ret.then === "function") {
          (ret as Promise<void>).catch((e) => console.error(e));
        }
      } catch (e) {
        console.error(e);
      }
    } else {
      console.warn(`Unhandled Flow message type: ${msgType}`);
    }
  }
}

export const FLOW_CLIENT = new FlowClient();
if (typeof window !== "undefined") {
  window.FLOW_CLIENT = FLOW_CLIENT;
  FLOW_CLIENT.connect();
}

export function changeFlowKey(key: string): void {
  if (!key) return;
  FLOW_KEY = key;
  FLOW_CLIENT.connect();
}

declare global {
  interface Window {
    FLOW_CLIENT: FlowClient;
  }
}
