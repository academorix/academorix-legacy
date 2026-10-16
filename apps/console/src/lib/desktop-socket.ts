import TauriWebSocket, { type ConnectionConfig, type Message } from "@tauri-apps/plugin-websocket";

/*
 * A `WebSocket` for the desktop shell (backlog 3D.4). A browser WebSocket cannot send an
 * `Authorization` header, and the desktop session is a bearer token (not a cookie), so the
 * realtime streams (presence, live tables, messages, Live Boards) would be refused. Tauri's
 * websocket plugin connects from Rust and does take headers. This is the small slice of the DOM
 * `WebSocket` that `createRealtime` (`@academorix/api/http`) uses, over that plugin.
 */

type Connect = (url: string, config?: ConnectionConfig) => Promise<TauriWebSocket>;

/** The slice of the DOM `WebSocket` the realtime client reads and writes. */
export interface DesktopSocket {
  readyState: number;
  onopen: (() => void) | null;
  onmessage: ((e: { data: string }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  send(data: string): void;
  close(): void;
}

const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 3;

/** The constructor `createRealtime({ WebSocket })` takes, over `connect` (a test passes its own). */
export function desktopWebSocket(connect: Connect = TauriWebSocket.connect.bind(TauriWebSocket)) {
  return class implements DesktopSocket {
    readyState = CONNECTING;
    onopen: (() => void) | null = null;
    onmessage: ((e: { data: string }) => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    private socket: TauriWebSocket | null = null;
    private wantClosed = false;

    constructor(
      url: string,
      _protocols?: string | string[],
      options?: { headers?: Record<string, string> },
    ) {
      void this.open(url, options?.headers);
    }

    private async open(url: string, headers?: Record<string, string>) {
      let socket: TauriWebSocket;
      try {
        socket = await connect(url, headers ? { headers } : undefined);
      } catch {
        this.readyState = CLOSED;
        this.onerror?.();
        this.onclose?.();
        return;
      }
      if (this.wantClosed) {
        await socket.disconnect().catch(() => undefined);
        return;
      }
      this.socket = socket;
      socket.addListener((m: Message) => {
        if (m.type === "Text") this.onmessage?.({ data: m.data });
        else if (m.type === "Close") this.ended();
        // Ping / Pong / Binary: answered by the transport; the streams only speak JSON text.
      });
      this.readyState = OPEN;
      this.onopen?.();
    }

    private ended() {
      if (this.readyState === CLOSED) return;
      this.readyState = CLOSED;
      this.onclose?.();
    }

    send(data: string): void {
      void this.socket?.send(data).catch(() => this.close());
    }

    close(): void {
      this.wantClosed = true;
      const socket = this.socket;
      this.socket = null;
      this.ended();
      void socket?.disconnect().catch(() => undefined);
    }
  };
}
