import * as Y from "yjs";

import { fromBase64, toBase64 } from "./protocol/base64";
import type {
  AiAwareWire,
  CursorWire,
  DocClientMessage,
  DocServerMessage,
  PeerWire,
  ViewWire,
} from "./protocol/protocol";
import { HEARTBEAT_MS } from "./protocol/rules";
import { Reconnector, type SocketOpener } from "./protocol/socket";

/*
 * The client side of a Live Board (Phase 2): a Yjs document kept in step with
 * `/studio/sync/:boardId`.
 *
 *   connect    → sync1 (our state vector)
 *   ← sync2    the server's diff for us + its state vector; we apply it, then
 *   → sync2    whatever the server lacks — which is every edit made while offline (4.6)
 *   ⇄ update   incremental Yjs updates both ways
 *   ⇄ aware    cursors and selections (ephemeral, never persisted)
 *
 * Local edits keep applying to the document while disconnected; the handshake on reconnect
 * carries them, so there is no outbox to replay and no Conflict Warning (CRDT merge).
 */

export const REMOTE = Symbol("remote");

export type DocStatus = "connecting" | "live" | "reconnecting" | "unavailable";

export interface PeerView extends PeerWire {
  cursor: CursorWire | null;
  selection: string[];
  /** This peer's AI, while it works (ADR 0039): cursor + the ids it drafts on. */
  ai: AiAwareWire | null;
  /** The step and the part of the board this peer has in view (Follow), once they shared it. */
  view: ViewWire | null;
  seenAt: number;
}

export interface DocSessionState {
  status: DocStatus;
  /** From the server's `hello`; false until known. */
  canEdit: boolean;
  /** First sync done: the document holds the server's state. */
  synced: boolean;
  peers: PeerView[];
  /** Set when the server refused the document (`not_found`, `too_large`, …). */
  error: string | null;
  /** The owning service's last stored snapshot (`saved` frames; the website's shared draft). */
  saved: { version: number; sv: string } | null;
  /** The owning service refused the latest snapshot (`refused` frames); cleared by the next save. */
  refused: { code: string; problem: string | null } | null;
  /**
   * The server refused an update this copy sent (`too_large`, `invalid`, `rate_limited`) and ends
   * the connection: the change was not kept. Read by the site's hook, which rejoins afresh.
   */
  lostChange: string | null;
}

const AWARE_MIN_MS = 50;

export class LiveDocSession {
  readonly doc = new Y.Doc();
  private conn: Reconnector;
  private state: DocSessionState = {
    status: "connecting",
    canEdit: false,
    synced: false,
    peers: [],
    error: null,
    saved: null,
    refused: null,
    lostChange: null,
  };
  private listeners = new Set<(s: DocSessionState) => void>();
  private peers = new Map<string, PeerView>();
  private self: string | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private awareTimer: ReturnType<typeof setTimeout> | null = null;
  private awareLast = 0;
  private aware: {
    cursor: CursorWire | null;
    selection: string[];
    ai?: AiAwareWire | null;
    view?: ViewWire | null;
  } | null = null;
  private handshaken = false;
  private applyingFrom: string | null = null;

  constructor(
    open: SocketOpener,
    path: string,
    private readonly now: () => number = Date.now,
  ) {
    this.conn = new Reconnector(open, path, {
      open: () => this.onOpen(),
      message: (d) => this.onMessage(d as DocServerMessage),
      down: (final) => this.onDown(final),
    });
    this.doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE || !this.handshaken) return;
      this.conn.send({ t: "update", update: toBase64(update) } satisfies DocClientMessage);
    });
  }

  start(): this {
    this.conn.start();
    return this;
  }

  subscribe(l: (s: DocSessionState) => void): () => void {
    this.listeners.add(l);
    l(this.state);
    return () => this.listeners.delete(l);
  }

  get snapshot(): DocSessionState {
    return this.state;
  }

  /**
   * The peer key of the sender whose update is being applied right now (ADR 0039), or null.
   * Read it synchronously inside a Y observer to name who changed an element; look the name
   * up in `snapshot.peers` (no known peer → "someone else").
   */
  get remoteFrom(): string | null {
    return this.applyingFrom;
  }

  /** The display name of a peer key, or null when that peer has not shared awareness. */
  peerName(key: string | null | undefined): string | null {
    return (key && this.peers.get(key)?.name) || null;
  }

  /**
   * Share the pointer (board metres) and selection; throttled to one frame per 50 ms. `ai` is
   * this member's AI while it works (ADR 0039); pass null when it stops. Omitted = unchanged.
   */
  setAwareness(cursor: CursorWire | null, selection: string[], ai?: AiAwareWire | null): void {
    const keep = ai === undefined ? (this.aware?.ai ?? null) : ai;
    const view = this.aware?.view ?? null;
    this.aware = { cursor, selection, ...(keep ? { ai: keep } : {}), ...(view ? { view } : {}) };
    this.sendAwareness();
  }

  /**
   * Share the step and the part of the board in view, so others can follow (CoachStudioLive);
   * null stops sharing it. Throttled with the pointer; the cursor and selection stay as they are.
   */
  setView(view: ViewWire | null): void {
    const cursor = this.aware?.cursor ?? null;
    const selection = this.aware?.selection ?? [];
    const ai = this.aware?.ai ?? null;
    this.aware = { cursor, selection, ...(ai ? { ai } : {}), ...(view ? { view } : {}) };
    this.sendAwareness();
  }

  private sendAwareness(): void {
    if (this.awareTimer) return;
    const wait = Math.max(0, this.awareLast + AWARE_MIN_MS - this.now());
    this.awareTimer = setTimeout(() => {
      this.awareTimer = null;
      this.awareLast = this.now();
      if (this.aware) this.conn.send({ t: "aware", ...this.aware } satisfies DocClientMessage);
    }, wait);
  }

  close(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.awareTimer) clearTimeout(this.awareTimer);
    this.conn.stop();
    this.doc.destroy();
  }

  // --- internals ---------------------------------------------------------------------------

  private set(patch: Partial<DocSessionState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l(this.state);
  }

  private onOpen(): void {
    this.handshaken = false;
    this.conn.send({
      t: "sync1",
      sv: toBase64(Y.encodeStateVector(this.doc)),
    } satisfies DocClientMessage);
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = setInterval(() => this.conn.send({ t: "heartbeat" }), HEARTBEAT_MS);
  }

  private onDown(final: boolean): void {
    this.handshaken = false;
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    this.peers.clear();
    this.set({ status: final ? "unavailable" : "reconnecting", peers: [] });
  }

  private onMessage(m: DocServerMessage): void {
    if (!m || typeof m !== "object") return;
    switch (m.t) {
      case "hello":
        this.self = m.self;
        this.set({ canEdit: m.canEdit });
        return;
      case "sync2": {
        Y.applyUpdate(this.doc, fromBase64(m.update), REMOTE);
        const missing = Y.encodeStateAsUpdate(this.doc, fromBase64(m.sv));
        // An empty update is 2 bytes (no structs, empty delete set).
        if (missing.length > 2 && this.state.canEdit)
          this.conn.send({ t: "sync2", update: toBase64(missing) } satisfies DocClientMessage);
        this.handshaken = true;
        this.set({ status: "live", synced: true, error: null });
        if (this.aware) this.conn.send({ t: "aware", ...this.aware } satisfies DocClientMessage);
        return;
      }
      case "update":
        this.applyingFrom = typeof m.from === "string" ? m.from : null;
        try {
          Y.applyUpdate(this.doc, fromBase64(m.update), REMOTE);
        } finally {
          this.applyingFrom = null;
        }
        return;
      case "aware": {
        if (m.peer.key === this.self) return;
        this.peers.set(m.peer.key, {
          ...m.peer,
          cursor: m.cursor,
          selection: m.selection,
          ai: m.ai ?? null,
          view: m.view ?? null,
          seenAt: this.now(),
        });
        this.set({ peers: [...this.peers.values()] });
        return;
      }
      case "peer_left":
        if (this.peers.delete(m.key)) this.set({ peers: [...this.peers.values()] });
        return;
      case "degraded":
        return;
      case "saved":
        this.set({ saved: { version: m.version, sv: m.sv }, refused: null });
        return;
      case "refused":
        this.set({ refused: { code: m.code, problem: m.problem } });
        return;
      case "error":
        if (m.code === "rate_limited" || m.code === "too_large" || m.code === "invalid")
          this.set({ lostChange: m.code });
        if (m.code === "rate_limited") return;
        {
          // `not_found` (no access) and `signed_out` (the credential ended, ACA-2769) are final:
          // no reconnect; `signed_out` reads like a sign-out to the app.
          const final = m.code === "not_found" || m.code === "signed_out";
          this.set({ error: m.code, ...(final ? { status: "unavailable" } : {}) });
          if (final) this.conn.stop();
        }
        return;
    }
  }
}
