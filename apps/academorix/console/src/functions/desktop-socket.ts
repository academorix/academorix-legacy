/*
 * A `WebSocket` for the desktop shell (backlog 3D.4). A webview's WebSocket cannot send an
 * `Authorization` header, and the desktop session is a bearer token, not a cookie, so the live
 * streams (presence, live tables, messages, Live Boards) would be refused. The shell opens them
 * instead (`src-tauri/src/live.rs`): three commands, granted to the main window only, that
 * connect to this build's API and nowhere else, with the session token added by the shell from
 * the keychain. The page passes no token and no header, and the token is never in the URL. This
 * is the slice of the DOM `WebSocket` that `createRealtime` (`@academorix/api/http`) uses, over
 * those commands. No imports, so it is tested (`scripts/__tests__/desktop-socket.test.mjs`).
 */

/** What the shell delivers: a text frame, or the end of the stream. */
type ShellMessage = { type?: string; data?: unknown } | string | null;

interface ShellSocket {
  addListener(cb: (m: ShellMessage) => void): unknown;
  send(message: string): Promise<void>;
  disconnect(): Promise<void>;
}

/** Opens a live stream; any headers the caller names are ignored (the shell adds its own). */
export type ShellConnect = (url: string) => Promise<ShellSocket>;

interface TauriCore {
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
  Channel: new () => { onmessage: ((m: ShellMessage) => void) | null };
}

/** The shell's `live_*` commands as a connect function, or null outside the app. */
export function shellConnect(): ShellConnect | null {
  const core = (globalThis as { __TAURI__?: { core?: TauriCore } }).__TAURI__?.core;
  if (!core?.invoke || !core.Channel) return null;
  return async (url) => {
    const listeners = new Set<(m: ShellMessage) => void>();
    const channel = new core.Channel();
    // oxlint-disable-next-line unicorn/prefer-add-event-listener -- a Tauri Channel is not an EventTarget: onmessage is its only API
    channel.onmessage = (m) => listeners.forEach((l) => l(m));
    const id = await core.invoke<number>("live_connect", { url, onMessage: channel });
    return {
      addListener: (cb) => listeners.add(cb),
      send: (text) => core.invoke("live_send", { id, text }),
      disconnect: () => core.invoke("live_close", { id }),
    };
  };
}

const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 3;

/** The constructor `createRealtime({ WebSocket })` takes, over the shell's connect. */
export function desktopWebSocket(connect: ShellConnect) {
  return class DesktopSocket {
    readyState = CONNECTING;
    onopen: (() => void) | null = null;
    onmessage: ((e: { data: string }) => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    private socket: ShellSocket | null = null;
    private wantClosed = false;

    // `createRealtime` also passes `{ headers: { Authorization } }`: not used, the shell adds it.
    constructor(url: string) {
      void this.open(url);
    }

    private async open(url: string) {
      let socket: ShellSocket;
      try {
        socket = await connect(url);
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
