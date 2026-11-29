import {
  MAX_AWARENESS_PER_SECOND,
  MAX_DOC_BYTES,
  MAX_UPDATE_BYTES,
  MAX_UPDATES_PER_SECOND,
  WindowLimiter,
  Y,
  base64Bytes,
  colourFor,
  fromBase64,
  toBase64,
  type AiAwareWire,
  type CursorWire,
  type DocClientMessage,
  type DocErrorCode,
  type PeerWire,
  type ViewWire,
} from "@academorix/collaboration";
import { warn } from "encore.dev/log";

import type { RoomRelay } from "../../../../../../lib/realtime/relay";

/*
 * Live Boards on one instance: the open Yjs documents, their connections, and the rules.
 *
 *   open       load the board's document from studio (admission = studio's read check; the
 *              tenant is AuthData's), tail its fan-out, `hello` with canEdit + colour
 *   sync1      reply with the diff the client lacks + our state vector; replay known cursors
 *   sync2 / update   editors only; ≤ 64 KiB a frame, ≤ 60 frames/s, document ≤ 512 KiB;
 *              applied, fanned out, persisted every 2 s while dirty (from the editor's own
 *              request context) and on an editor's leave — so the last leave persists at once
 *   aware      cursor + selection, ≤ 30 frames/s, relayed (never persisted); an editor's frame
 *              may carry an `ai` part (ADR 0039: their AI's cursor + the ids it drafts on) while
 *              `ai.studio.liveParticipant` is on for them — same limit, never persisted
 *   relayed updates carry `from` (the sender's peer key) so a client can name who changed what
 *
 * Remote instances apply each other's updates to their copy; only the instance that received
 * an edit persists it, and studio merges what it is sent, so concurrent persists are safe.
 */

export const PERSIST_EVERY_MS = 2_000;

export interface BoardConn {
  key: string;
  tenantId: string;
  userId: string;
  name: string;
  send(m: DocOutFrame): void;
}

export interface DocOutFrame {
  t: string;
  self?: string;
  canEdit?: boolean;
  colour?: number;
  update?: string;
  sv?: string;
  peer?: PeerWire;
  cursor?: CursorWire | null;
  selection?: string[];
  key?: string;
  mode?: string;
  code?: string;
  /** update: the sender's peer key (ADR 0039). */
  from?: string;
  /** aware: the sender's AI, while it works (ADR 0039). */
  ai?: AiAwareWire | null;
  /** aware: the sender's step and viewport (Follow). */
  view?: ViewWire | null;
}

export type BoardEvent =
  | { t: "update"; update: string; from: string }
  | {
      t: "aware";
      peer: PeerWire;
      cursor: CursorWire | null;
      selection: string[];
      ai?: AiAwareWire | null;
      view?: ViewWire | null;
    }
  | { t: "peer_left"; key: string };

export interface BoardStore {
  /** The board's state (base64) + whether the caller may edit; throws not_found. */
  load(boardId: string): Promise<{ state: string; canEdit: boolean }>;
  /** Merge-persist the full state (base64) as the calling Member. */
  save(boardId: string, state: string): Promise<void>;
  /**
   * Whether the calling Member's AI may show on the board (`ai.studio.liveParticipant`, ADR
   * 0039). Absent = never: an `ai` part is dropped.
   */
  aiAllowed?(): Promise<boolean>;
}

interface LiveDoc {
  key: string;
  boardId: string;
  doc: Y.Doc;
  conns: Map<string, { conn: BoardConn; canEdit: boolean }>;
  peers: Map<
    string,
    {
      peer: PeerWire;
      cursor: CursorWire | null;
      selection: string[];
      ai?: AiAwareWire | null;
      view?: ViewWire | null;
    }
  >;
  dirty: boolean;
  lastPersist: number;
  approxBytes: number;
}

interface ConnLimits {
  updates: WindowLimiter;
  aware: WindowLimiter;
  /** The Member's `ai.studio.liveParticipant`, read once on their first `ai` part. */
  ai: Promise<boolean> | null;
}

export const docKey = (tenant: string, boardId: string) => `${tenant}/${boardId}`;

export class BoardHub {
  private docs = new Map<string, LiveDoc>();
  private loading = new Map<string, Promise<LiveDoc>>();
  private limits = new Map<string, ConnLimits>();
  private readonly now: () => number;

  constructor(
    private readonly relay: RoomRelay<BoardEvent>,
    private readonly store: BoardStore,
    now?: () => number,
  ) {
    this.now = now ?? Date.now;
  }

  /** Admit and attach a connection; false (after an `error`) when the board is not readable. */
  async open(conn: BoardConn, boardId: string): Promise<boolean> {
    const key = docKey(conn.tenantId, boardId);
    let loaded: { state: string; canEdit: boolean };
    try {
      loaded = await this.store.load(boardId);
    } catch (e) {
      const code = (e as { code?: string }).code;
      conn.send({ t: "error", code: code === "not_found" ? "not_found" : "unavailable" });
      return false;
    }
    let d = this.docs.get(key);
    if (!d) {
      let p = this.loading.get(key);
      if (!p) {
        p = this.attach(key, boardId, loaded.state);
        this.loading.set(key, p);
      }
      d = await p;
      this.loading.delete(key);
    } else {
      // Another instance may have persisted edits this copy has not tailed yet: merge them.
      Y.applyUpdate(d.doc, fromBase64(loaded.state), REMOTE);
    }
    d.conns.set(conn.key, { conn, canEdit: loaded.canEdit });
    this.limits.set(conn.key, {
      updates: new WindowLimiter(MAX_UPDATES_PER_SECOND),
      aware: new WindowLimiter(MAX_AWARENESS_PER_SECOND),
      ai: null,
    });
    conn.send({
      t: "hello",
      self: conn.key,
      canEdit: loaded.canEdit,
      colour: colourFor(conn.userId),
    });
    return true;
  }

  async handle(conn: BoardConn, boardId: string, m: DocClientMessage): Promise<void> {
    const d = this.docs.get(docKey(conn.tenantId, boardId));
    const c = d?.conns.get(conn.key);
    const lim = this.limits.get(conn.key);
    if (!d || !c || !lim) return;
    switch (m.t) {
      case "sync1": {
        let sv: Uint8Array | undefined;
        try {
          sv = fromBase64(m.sv);
          conn.send({
            t: "sync2",
            update: toBase64(Y.encodeStateAsUpdate(d.doc, sv)),
            sv: toBase64(Y.encodeStateVector(d.doc)),
          });
        } catch {
          return this.fail(conn, "invalid");
        }
        for (const p of d.peers.values())
          if (p.peer.key !== conn.key) conn.send({ t: "aware", ...p });
        return;
      }
      case "sync2":
      case "update":
        return this.update(d, c, lim, m.update);
      case "aware": {
        if (!lim.aware.take(this.now())) return;
        const peer: PeerWire = {
          key: conn.key,
          userId: conn.userId,
          name: conn.name,
          colour: colourFor(conn.userId),
        };
        // The AI part: editors only, flag on only; ids and metres, never a draft (ADR 0039).
        let ai: AiAwareWire | null = null;
        if (m.ai && c.canEdit) {
          if (!lim.ai)
            lim.ai = (this.store.aiAllowed?.() ?? Promise.resolve(false)).catch(() => false);
          if (await lim.ai) ai = m.ai;
        }
        const ev = {
          t: "aware" as const,
          peer,
          cursor: m.cursor,
          selection: m.selection,
          ...(ai ? { ai } : {}),
          // Where they look: a step and metres only, already narrowed by `parseView`.
          ...(m.view ? { view: m.view } : {}),
        };
        await this.publish(d, ev);
        return;
      }
      case "heartbeat":
        return this.maybePersist(d, c);
    }
  }

  async close(conn: BoardConn, boardId: string): Promise<void> {
    const key = docKey(conn.tenantId, boardId);
    const d = this.docs.get(key);
    this.limits.delete(conn.key);
    const c = d?.conns.get(conn.key);
    if (!d || !c) return;
    // An editor leaving persists what is dirty (the last one always does: 4.4).
    if (c.canEdit && d.dirty) await this.persist(d);
    d.conns.delete(conn.key);
    await this.publish(d, { t: "peer_left", key: conn.key }).catch(() => undefined);
    if (!d.conns.size) {
      this.relay.unwatch(key);
      this.docs.delete(key);
      d.doc.destroy();
    }
  }

  /** The relay's delivery callback (own and other instances' events, in seq order). */
  deliver = (key: string, _seq: number, ev: BoardEvent): void => {
    const d = this.docs.get(key);
    if (!d) return;
    if (ev.t === "update") {
      try {
        Y.applyUpdate(d.doc, fromBase64(ev.update), REMOTE);
        d.approxBytes += base64Bytes(ev.update);
      } catch {
        return;
      }
      for (const { conn } of d.conns.values())
        if (conn.key !== ev.from) conn.send({ t: "update", update: ev.update, from: ev.from });
      return;
    }
    if (ev.t === "aware") {
      d.peers.set(ev.peer.key, {
        peer: ev.peer,
        cursor: ev.cursor,
        selection: ev.selection,
        ...(ev.ai ? { ai: ev.ai } : {}),
        ...(ev.view ? { view: ev.view } : {}),
      });
      for (const { conn } of d.conns.values()) if (conn.key !== ev.peer.key) conn.send(ev);
      return;
    }
    d.peers.delete(ev.key);
    for (const { conn } of d.conns.values()) conn.send(ev);
  };

  /** Open documents on this instance (tests, metrics). */
  openDocs(): string[] {
    return [...this.docs.keys()];
  }

  // --- internals ---------------------------------------------------------------------------

  private async attach(key: string, boardId: string, state: string): Promise<LiveDoc> {
    // Tail first, then load: an update published in between is applied twice, harmlessly.
    this.relay.watch(key, (await this.relay.current(key)) + 1);
    const doc = new Y.Doc();
    const bytes = fromBase64(state);
    Y.applyUpdate(doc, bytes, REMOTE);
    const d: LiveDoc = {
      key,
      boardId,
      doc,
      conns: new Map(),
      peers: new Map(),
      dirty: false,
      lastPersist: this.now(),
      approxBytes: bytes.length,
    };
    this.docs.set(key, d);
    return d;
  }

  private fail(conn: BoardConn, code: DocErrorCode): void {
    conn.send({ t: "error", code });
  }

  private async update(
    d: LiveDoc,
    c: { conn: BoardConn; canEdit: boolean },
    lim: ConnLimits,
    update: string,
  ): Promise<void> {
    if (!c.canEdit) return this.fail(c.conn, "read_only");
    const size = base64Bytes(update);
    if (size > MAX_UPDATE_BYTES) return this.fail(c.conn, "too_large");
    if (!lim.updates.take(this.now())) return this.fail(c.conn, "rate_limited");
    if (d.approxBytes + size > MAX_DOC_BYTES) {
      // The estimate only grows; re-measure before refusing.
      d.approxBytes = Y.encodeStateAsUpdate(d.doc).length;
      if (d.approxBytes + size > MAX_DOC_BYTES) return this.fail(c.conn, "too_large");
    }
    try {
      Y.applyUpdate(d.doc, fromBase64(update), c.conn.key);
    } catch {
      return this.fail(c.conn, "invalid");
    }
    d.approxBytes += size;
    d.dirty = true;
    await this.publish(d, { t: "update", update, from: c.conn.key });
    await this.maybePersist(d, c);
  }

  private async publish(d: LiveDoc, ev: BoardEvent): Promise<void> {
    try {
      const r = await this.relay.publish(d.key, ev);
      if (!r.fannedOut)
        for (const { conn } of d.conns.values()) conn.send({ t: "degraded", mode: "partial" });
    } catch (e) {
      // Cache down: this instance's connections still get it directly.
      warn("studio-sync relay unavailable", { error: String(e) });
      this.deliver(d.key, 0, ev);
    }
  }

  private async maybePersist(d: LiveDoc, c: { canEdit: boolean }): Promise<void> {
    if (!c.canEdit || !d.dirty || this.now() - d.lastPersist < PERSIST_EVERY_MS) return;
    await this.persist(d);
  }

  private async persist(d: LiveDoc): Promise<void> {
    d.dirty = false;
    d.lastPersist = this.now();
    try {
      const state = Y.encodeStateAsUpdate(d.doc);
      d.approxBytes = state.length;
      await this.store.save(d.boardId, toBase64(state));
    } catch (e) {
      d.dirty = true;
      warn("live board persist failed; will retry", { board: d.boardId, error: String(e) });
    }
  }
}

const REMOTE = "remote";
