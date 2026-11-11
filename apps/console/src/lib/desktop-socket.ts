/*
 * A `WebSocket` for the desktop shell (backlog 3D.4). A webview's WebSocket cannot send an
 * `Authorization` header, and the desktop session is a bearer token, not a cookie, so the live
 * streams (presence, live tables, messages, Live Boards) would be refused. Tauri's websocket
 * plugin connects from Rust and does take headers (`window.__TAURI__.websocket`, granted to the
 * main window as `websocket:default`). This is the slice of the DOM `WebSocket` that
 * `createRealtime` (`@academorix/api/http`) uses, over that plugin. The token travels only in
 * the header, never in the URL. No imports, so it is tested (`scripts/desktop-socket.test.mjs`).
 */

/** What the plugin delivers: a frame, or (when the connection breaks) an error string. */
type PluginMessage = { type?: string; data?: unknown } | string | null;

interface PluginSocket {
  addListener(cb: (m: PluginMessage) => void): unknown;
  send(message: string): Promise<void>;
  disconnect(): Promise<void>;
}

export type PluginConnect = (
  url: string,
  config?: { headers?: Record<string, string> },
) => Promise<PluginSocket>;

const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 3;

/** The plugin's `connect`, or null outside the app. */
export function pluginConnect(): PluginConnect | null {
  const ws = (globalThis as { __TAURI__?: { websocket?: { connect?: PluginConnect } } }).__TAURI__
    ?.websocket;
  return ws?.connect ? (url, config) => ws.connect!(url, config) : null;
}

/** The constructor `createRealtime({ WebSocket })` takes, over the plugin's `connect`. */
export function desktopWebSocket(connect: PluginConnect) {
  return class DesktopSocket {
    readyState = CONNECTING;
    onopen: (() => void) | null = null;
    onmessage: ((e: { data: string }) => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    private socket: PluginSocket | null = null;
    private wantClosed = false;

    constructor(
      url: string,
      _protocols?: string | string[],
      options?: { headers?: Record<string, string> },
    ) {
      void this.open(url, options?.headers);
    }

    private async open(url: string, headers?: Record<string, string>) {
      let socket: PluginSocket;
      try {
        socket = await connect(url, headers ? { headers } : undefined);
      } catch {
        this.ended();
        return;
      }
      if (this.wantClosed) {
        void socket.disconnect().catch(() => undefined);
        return;
      }
      this.socket = socket;
      socket.addListener((m) => {
        if (m && typeof m === "object" && m.type === "Text" && typeof m.data === "string")
          this.onmessage?.({ data: m.data });
        // A close frame, or the transport's error (a string): the stream is over.
        else if (!m || typeof m !== "object" || m.type === "Close") this.ended();
        // Ping / Pong / Binary: the streams speak JSON text only.
      });
      this.readyState = OPEN;
      this.onopen?.();
    }

    private ended() {
      if (this.readyState === CLOSED) return;
      this.readyState = CLOSED;
      this.socket = null;
      this.onclose?.();
    }

    send(data: string): void {
      void this.socket?.send(data).catch(() => this.close());
    }

    close(): void {
      this.wantClosed = true;
      const socket = this.socket;
      this.ended();
      void socket?.disconnect().catch(() => undefined);
    }
  };
}
