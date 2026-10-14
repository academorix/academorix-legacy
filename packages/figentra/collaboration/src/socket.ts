import { backoffDelay } from "./rules";

/*
 * The one thing a session needs from a platform: open a socket to a stream path. The web and
 * native WebSocket adapters live in `@academorix/api` (they know the API origin and the
 * credential); tests pass an in-memory pair.
 */

export interface SocketHandlers {
  onOpen(): void;
  onMessage(data: unknown): void;
  /** `final` = the server refused the handshake for good (unauthenticated / not found). */
  onClose(info: { final: boolean }): void;
}

export interface OpenSocket {
  send(message: object): void;
  close(): void;
}

export type SocketOpener = (path: string, handlers: SocketHandlers) => OpenSocket;

/**
 * Keeps one logical connection up: opens, and on a drop reopens after 1, 2, 4 … 30 s (1.7).
 * The backoff resets once a connection has stayed open for a heartbeat.
 */
export class Reconnector {
  private socket: OpenSocket | null = null;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stableTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  connected = false;

  constructor(
    private readonly open: SocketOpener,
    private readonly path: string,
    private readonly on: {
      open(): void;
      message(data: unknown): void;
      down(final: boolean): void;
    },
  ) {}

  start(): void {
    this.stopped = false;
    this.connect();
  }

  send(message: object): boolean {
    if (!this.connected || !this.socket) return false;
    try {
      this.socket.send(message);
      return true;
    } catch {
      return false;
    }
  }

  /** Reconnect delays used so far (tests read the schedule from the timers instead). */
  get attempts(): number {
    return this.attempt;
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.stableTimer) clearTimeout(this.stableTimer);
    this.timer = null;
    const s = this.socket;
    this.socket = null;
    this.connected = false;
    s?.close();
  }

  private connect(): void {
    if (this.stopped) return;
    let closed = false;
    let sock: OpenSocket | null = null;
    sock = this.open(this.path, {
      onOpen: () => {
        if (closed || this.stopped) return;
        this.connected = true;
        this.stableTimer = setTimeout(() => (this.attempt = 0), 10_000);
        this.on.open();
      },
      onMessage: (d) => {
        if (!closed && !this.stopped) this.on.message(d);
      },
      onClose: ({ final }) => {
        if (closed) return;
        closed = true;
        this.connected = false;
        if (this.stableTimer) clearTimeout(this.stableTimer);
        if (this.socket === sock) this.socket = null;
        if (this.stopped) return;
        this.on.down(final);
        if (final) return;
        const delay = backoffDelay(this.attempt++);
        this.timer = setTimeout(() => this.connect(), delay);
      },
    });
    if (!closed) this.socket = sock;
  }
}
