import { describe, expect, test } from "bun:test";

import {
  DEFAULT_REQUEST_TIMEOUT_MS,
  FlowClient,
  FlowRequestError,
  FlowRequestTimeoutError,
} from "../src/flow";

type Listener = (event: {
  data?: string;
  code?: number;
  reason?: string;
}) => void;

class FakeSocket {
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readyState = FakeSocket.OPEN;
  sent: Record<string, unknown>[] = [];
  throwOnSend = false;
  private listeners: Record<string, Listener[]> = {};

  addEventListener(type: string, listener: Listener) {
    this.listeners[type] ??= [];
    this.listeners[type].push(listener);
  }

  send(raw: string) {
    if (this.throwOnSend) {
      throw new Error("Send failed");
    }
    this.sent.push(JSON.parse(raw) as Record<string, unknown>);
  }

  close() {
    this.readyState = FakeSocket.CLOSED;
  }

  emit(type: string, event: { data?: string; code?: number; reason?: string }) {
    for (const listener of this.listeners[type] ?? []) {
      listener(event);
    }
  }
}

function createConnectedClient(): {
  client: FlowClient;
  socket: FakeSocket;
  deliver: (msg: Record<string, unknown>) => void;
} {
  const client = new FlowClient();
  const socket = new FakeSocket();
  const clientAny = client as unknown as {
    _connection: FakeSocket | null;
    _handleMessage: (event: MessageEvent) => void;
  };
  clientAny._connection = socket;
  client.flowConnected.set();
  client.deviceConnected.set();
  return {
    client,
    socket,
    deliver: (msg: Record<string, unknown>) =>
      clientAny._handleMessage({ data: JSON.stringify(msg) } as MessageEvent),
  };
}

describe("FlowClient", () => {
  test("default request timeout is 3 minutes", () => {
    expect(DEFAULT_REQUEST_TIMEOUT_MS).toBe(180_000);
  });

  test("resolves matching response and rejects error responses with FlowRequestError", async () => {
    const { client, socket, deliver } = createConnectedClient();

    const okPromise = client.sendMessageRequest("settings.list_components");
    await Promise.resolve();
    expect(socket.sent).toHaveLength(1);
    const okReqId = socket.sent[0].req_id;
    deliver({ res_req_id: okReqId, components: {} });
    await expect(okPromise).resolves.toEqual({
      res_req_id: okReqId,
      components: {},
    });

    const errPromise = client.sendMessageRequest("data.photos.list_albums");
    await Promise.resolve();
    const errReqId = socket.sent[1].req_id;
    deliver({ res_req_id: errReqId, error: "NotAuthenticated" });
    await expect(errPromise).rejects.toBeInstanceOf(FlowRequestError);
    await expect(errPromise).rejects.toThrow("NotAuthenticated");
  });

  test("times out waiting for response and waiting for connection", async () => {
    const { client } = createConnectedClient();
    await expect(
      client.sendMessageRequest("slow.request", {}, 20),
    ).rejects.toBeInstanceOf(FlowRequestTimeoutError);

    const disconnected = new FlowClient();
    await expect(
      disconnected.sendMessageRequest("slow.connect", {}, 20),
    ).rejects.toBeInstanceOf(FlowRequestTimeoutError);
  });

  test("rejects outstanding requests on device_disconnected", async () => {
    const { client, deliver } = createConnectedClient();
    const pending = client.sendMessageRequest(
      "data.photos.list_albums",
      {},
      5000,
    );
    await Promise.resolve();
    deliver({ type: "device_disconnected" });
    await expect(pending).rejects.toThrow("Device disconnected");
    expect(client.deviceConnected.isSet()).toBe(false);
  });

  test("cleans up outstanding request when socket.send throws", async () => {
    const { client, socket } = createConnectedClient();
    socket.throwOnSend = true;
    await expect(
      client.sendMessageRequest("settings.set", { key: "x" }, 5000),
    ).rejects.toThrow("Send failed");
    const outstanding = (
      client as unknown as { outstandingReqs: Record<number, unknown> }
    ).outstandingReqs;
    expect(Object.keys(outstanding)).toHaveLength(0);
  });
});
