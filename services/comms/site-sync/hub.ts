// Academorix file contract:
// Purpose: hub, part of this unit.
// Boundary: what hub declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import {
  HEARTBEAT_MS,
  MAX_AWARENESS_PER_SECOND,
  MAX_DOC_BYTES,
  MAX_UPDATE_BYTES,
  MAX_UPDATES_PER_SECOND,
  WindowLimiter,
  Y,
  base64Bytes,
  colourFor,
  fromBase64,
  hasSection,
  toBase64,
  type CursorWire,
  type DocClientMessage,
  type DocErrorCode,
  type PeerWire,
} from "@academorix/collaboration";
import { warn } from "encore.dev/log";

import type { RoomRelay } from "../../lib/realtime/relay";

/*
 * The website's shared live draft on one instance (plan sites-builder-2026-11-12 §18): the open
 * Yjs copy per academy, its connections, and the rules. Same shape as studio-sync's board hub,
 * with what the website adds:
 *
 *   open        load the shared state from marketing as the member (admission: own academy,
 *               `site.content.edit` re-read from iam, `sites.builder` + `sites.coedit`); ask for
 *               a compaction when no live session holds the draft anywhere; `hello` + the last
 *               snapshot (`saved`)
 *   sync1       the diff the client lacks + our state vector; replay the others' selections
 *   sync2 / update   ≤ 64 KiB a frame, ≤ 60 frames/s, the state ≤ 512 KiB; applied, fanned out
 *   aware       the selected section only (an id the document has; never a cursor), ≤ 30/s
 *   heartbeat   re-admission once a minute (refused: `not_found`, the stream closes), the live
 *               mark, and the snapshot when due
 *   snapshot    every 2 s while dirty and on a leave, as the member whose edit made it due:
 *               marketing merges, checks and writes the draft; the answer is fanned out as
 *               `saved` / `refused`, and a draft folded in on marketing's side as an update
 *
 * Re-admission runs on every frame (cheap: it asks only once a minute), and a connection that has
 * not been admitted for a minute and two heartbeats is refused when an event is delivered to it,
 * so a client that never sends a heartbeat (or only reads) cannot outlive its access. A refused
 * update ends the connection: the client rejoins with a fresh copy instead of staying out of step.
 *
 * Every admitted member edits (admission is the edit permission). Only the instance that received
 * an edit persists it; marketing merges what it is sent, so concurrent persists are safe.
 */

export const PERSIST_EVERY_MS = 2_000;
/** Re-admission period (presence's `READMIT_MS`). */
export const READMIT_MS = 60_000;
/** Members on one academy's draft per instance (§18.6). */
export const MAX_EDITORS = 20;
/** How often an open copy refreshes the "live session" mark (its TTL is 90 s). */
export const LIVE_MARK_MS = 20_000;
/** Connections of one member on one academy's draft, per instance (several tabs and devices). */
export const MAX_CONNS_PER_USER = 5;
/**
 * `sync1` per connection: 2 in 10 s. One join is one `sync1` (it returns up to 512 KiB, so it has
 * its own small budget apart from the 60/s of updates); a second covers one client-side resync.
 */
export const SYNC1_MAX = 2;
export const SYNC1_WINDOW_MS = 10_000;

export interface SiteConn {
  key: string;
  tenantId: string;
  userId: string;
  name: string;
  send(m: SiteOutFrame): void;
  /** End the stream (re-admission refused). */
  close(): void;
}

/** One outbound frame (flat, as the Encore endpoint declares it). */
export interface SiteOutFrame {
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
  version?: number;
  problem?: string | null;
}

export type SiteEvent =
  | { t: "update"; update: string; from: string }
  | { t: "aware"; peer: PeerWire; selection: string[] }
  | { t: "peer_left"; key: string }
  | { t: "saved"; version: number; sv: string }
  | { t: "refused"; code: string; problem: string | null };

export interface SiteLoad {
  state: string;
  version: number;
  sv: string;
  /** The academy is read-only now (absent: not). */
  readOnly?: boolean;
}

export interface SiteSave {
  version: number;
  saved: boolean;
  /** The stored draft equals this state's projection (saved now, or nothing to save). */
  current: boolean;
  problem: { code: string; message: string } | null;
  sv: string;
  lack: string;
}

/** Marketing, called as the member whose request is running. */
export interface SiteStore {
  /** The shared state; throws `not_found` when the member is not admitted. */
  load(compact: boolean): Promise<SiteLoad>;
  /** The snapshot: merge the full state (base64) and write the draft when it passes. */
  save(state: string): Promise<SiteSave>;
  /** Re-admission: still admitted, and whether the academy is read-only now. */
  access(): Promise<{ readable: boolean; readOnly?: boolean }>;
}

/** The cross-instance "a live session holds this draft" mark (cache). */
export interface LiveMarks {
  held(tenant: string): Promise<boolean>;
  mark(tenant: string): Promise<void>;
}

interface Member {
  conn: SiteConn;
  admittedAt: number;
  /** The academy is read-only (as of the open or the last re-admission): no edits. */
  readOnly: boolean;
}

interface LiveDoc {
  key: string;
  doc: Y.Doc;
  conns: Map<string, Member>;
  peers: Map<string, { peer: PeerWire; selection: string[] }>;
  dirty: boolean;
  /** The connection whose edit made the copy dirty: the snapshot runs as them. */
  dirtyBy: string | null;
  lastPersist: number;
  lastMark: number;
  approxBytes: number;
  saved: { version: number; sv: string };
  /** The last snapshot was refused (cleared by the next `saved`): every joiner gets it too. */
  refused: { code: string; problem: string | null } | null;
  /** The highest relay sequence seen here (a lower one published later means it restarted). */
  high: number;
  /** Refreshes the live mark while the copy is open, even when no frame arrives (L9). */
  timer: ReturnType<typeof setInterval> | null;
}

interface ConnLimits {
  updates: WindowLimiter;
  aware: WindowLimiter;
  sync1: WindowLimiter;
}

const REMOTE = "remote";
const STORE = "store";

export class SiteHub {
  private docs = new Map<string, LiveDoc>();
  private loading = new Map<string, Promise<LiveDoc>>();
  private limits = new Map<string, ConnLimits>();
  private readonly now: () => number;

  constructor(
    private readonly relay: RoomRelay<SiteEvent>,
    private readonly store: SiteStore,
    private readonly marks: LiveMarks,
    now?: () => number,
  ) {
    this.now = now ?? Date.now;
  }

  /** Admit and attach a connection; false (after an `error`) when it is refused. */
  async open(conn: SiteConn): Promise<boolean> {
    const key = conn.tenantId;
    const open = this.docs.get(key);
    // Compaction only when no copy is open here or anywhere (a held copy would merge its old
    // history back). A cache failure counts as held.
    const compact =
      !open && !this.loading.has(key) && !(await this.marks.held(key).catch(() => true));
    let loaded: SiteLoad;
    try {
      loaded = await this.store.load(compact);
    } catch (e) {
      const code = (e as { code?: string }).code;
      conn.send({ t: "error", code: code === "not_found" ? "not_found" : "unavailable" });
      return false;
    }
    let d = this.docs.get(key);
    if (!d) {
      let p = this.loading.get(key);
      if (!p) {
        p = this.attach(key, loaded);
        this.loading.set(key, p);
      }
      d = await p;
      this.loading.delete(key);
    } else {
      // Another instance may have persisted edits this copy has not tailed yet, or marketing
      // folded in a draft saved elsewhere: merge them, and hand what was new to every member.
      const before = Y.encodeStateVector(d.doc);
      const was = Y.snapshot(d.doc);
      Y.applyUpdate(d.doc, fromBase64(loaded.state), REMOTE);
      // Only when something is new: a bare delete set makes every update look non-empty.
      if (!Y.equalSnapshots(was, Y.snapshot(d.doc))) {
        const fresh = Y.encodeStateAsUpdate(d.doc, before);
        await this.publish(d, { t: "update", update: toBase64(fresh), from: STORE });
      }
      if (loaded.version > d.saved.version) d.saved = { version: loaded.version, sv: loaded.sv };
    }
    // The caps are checked only now, after the store admitted this member: a non-member is
    // refused as `not_found` above and never learns that the room is full (L11).
    let mine = 0;
    for (const m of d.conns.values()) if (m.conn.userId === conn.userId) mine++;
    if (d.conns.size >= MAX_EDITORS || mine >= MAX_CONNS_PER_USER) {
      conn.send({ t: "error", code: "unavailable" });
      return false;
    }
    const now = this.now();
    const readOnly = loaded.readOnly === true;
    d.conns.set(conn.key, { conn, admittedAt: now, readOnly });
    this.limits.set(conn.key, {
      updates: new WindowLimiter(MAX_UPDATES_PER_SECOND),
      aware: new WindowLimiter(MAX_AWARENESS_PER_SECOND),
      sync1: new WindowLimiter(SYNC1_MAX, SYNC1_WINDOW_MS),
    });
    await this.mark(d, true);
    conn.send({ t: "hello", self: conn.key, canEdit: !readOnly, colour: colourFor(conn.userId) });
    conn.send({ t: "saved", version: d.saved.version, sv: d.saved.sv });
    // A joiner never sees "saved" over a draft whose last snapshot was refused.
    if (d.refused) conn.send({ t: "refused", code: d.refused.code, problem: d.refused.problem });
    return true;
  }

  async handle(conn: SiteConn, m: DocClientMessage): Promise<void> {
    const d = this.docs.get(conn.tenantId);
    const c = d?.conns.get(conn.key);
    const lim = this.limits.get(conn.key);
    if (!d || !c || !lim) return;
    // Every frame, not only heartbeats: a client that never sends one is asked all the same.
    if (!(await this.readmit(d, c))) return;
    switch (m.t) {
      case "sync1": {
        // One join is one sync1, and each answer can be 512 KiB: its own small limiter (M3).
        if (!lim.sync1.take(this.now())) return this.refuse(conn, "rate_limited");
        try {
          const sv = fromBase64(m.sv);
          conn.send({
            t: "sync2",
            update: toBase64(Y.encodeStateAsUpdate(d.doc, sv)),
            sv: toBase64(Y.encodeStateVector(d.doc)),
          });
        } catch {
          return this.refuse(conn, "invalid");
        }
        for (const p of d.peers.values())
          if (p.peer.key !== conn.key)
            conn.send({ t: "aware", peer: p.peer, cursor: null, selection: p.selection });
        return;
      }
      case "sync2":
      case "update":
        // A read-only academy co-edits nothing, not even in memory (M2).
        if (c.readOnly) return this.refuse(conn, "read_only");
        return this.update(d, c, lim, m.update);
      case "aware": {
        if (!lim.aware.take(this.now())) return;
        const peer: PeerWire = {
          key: conn.key,
          userId: conn.userId,
          name: conn.name,
          colour: colourFor(conn.userId),
        };
        // Section level only (§18.7): one id the document has, never a cursor or free text.
        const id = m.selection.find((s) => hasSection(d.doc, s));
        await this.publish(d, { t: "aware", peer, selection: id ? [id] : [] });
        return;
      }
      case "heartbeat": {
        await this.mark(d, false);
        return this.maybePersist(d, c);
      }
    }
  }

  async close(conn: SiteConn): Promise<void> {
    const key = conn.tenantId;
    const d = this.docs.get(key);
    this.limits.delete(conn.key);
    const c = d?.conns.get(conn.key);
    if (!d || !c) return;
    // The member whose edit is waiting persists it as they leave; the last leave always does.
    // The last leave also persists when the copy holds edits another instance relayed (its own
    // dirty mark is unset, but the stored state may lack them if that instance is gone).
    const last = d.conns.size === 1;
    if (
      (d.dirty && (d.dirtyBy === conn.key || last || !d.dirtyBy || !d.conns.has(d.dirtyBy))) ||
      (last && !d.dirty && !sameVector(Y.encodeStateVector(d.doc), d.saved.sv))
    )
      await this.persist(d);
    d.conns.delete(conn.key);
    d.peers.delete(conn.key);
    await this.publish(d, { t: "peer_left", key: conn.key }).catch(() => undefined);
    if (!d.conns.size) this.destroy(d);
  }

  /** The relay's delivery callback (own and other instances' events, in seq order). */
  deliver = (key: string, _seq: number, ev: SiteEvent): void => {
    let d = this.docs.get(key);
    if (!d) return;
    if (_seq > d.high) d.high = _seq;
    // Connections not admitted for a minute and two heartbeats are refused, whatever they send.
    this.sweep(d);
    d = this.docs.get(key);
    if (!d) return;
    switch (ev.t) {
      case "update": {
        try {
          Y.applyUpdate(d.doc, fromBase64(ev.update), REMOTE);
          d.approxBytes += base64Bytes(ev.update);
        } catch {
          return;
        }
        for (const { conn } of d.conns.values())
          if (conn.key !== ev.from) conn.send({ t: "update", update: ev.update });
        return;
      }
      case "aware": {
        d.peers.set(ev.peer.key, { peer: ev.peer, selection: ev.selection });
        for (const { conn } of d.conns.values())
          if (conn.key !== ev.peer.key)
            conn.send({ t: "aware", peer: ev.peer, cursor: null, selection: ev.selection });
        return;
      }
      case "peer_left": {
        d.peers.delete(ev.key);
        for (const { conn } of d.conns.values()) conn.send(ev);
        return;
      }
      case "saved": {
        if (ev.version >= d.saved.version) {
          d.saved = { version: ev.version, sv: ev.sv };
          d.refused = null;
        }
        for (const { conn } of d.conns.values()) conn.send(ev);
        return;
      }
      case "refused": {
        d.refused = { code: ev.code, problem: ev.problem };
        for (const { conn } of d.conns.values()) conn.send(ev);
        return;
      }
    }
  };

  /** Open documents on this instance (tests, metrics). */
  openDocs(): string[] {
    return [...this.docs.keys()];
  }

  // --- internals ---------------------------------------------------------------------------

  private async attach(key: string, loaded: SiteLoad): Promise<LiveDoc> {
    // Tail first, then load: an update published in between is applied twice, harmlessly.
    this.relay.watch(key, (await this.relay.current(key)) + 1);
    const doc = new Y.Doc();
    const bytes = fromBase64(loaded.state);
    Y.applyUpdate(doc, bytes, REMOTE);
    const now = this.now();
    const d: LiveDoc = {
      key,
      doc,
      conns: new Map(),
      peers: new Map(),
      dirty: false,
      dirtyBy: null,
      lastPersist: now,
      lastMark: -Infinity,
      approxBytes: bytes.length,
      saved: { version: loaded.version, sv: loaded.sv },
      refused: null,
      high: 0,
      timer: null,
    };
    // L9: the mark (90 s TTL) is refreshed on a timer, so a quiet but open copy is still "held"
    // and no other instance compacts the history underneath it.
    d.timer = setInterval(() => void this.mark(d, true).catch(() => undefined), LIVE_MARK_MS);
    d.timer.unref?.();
    this.docs.set(key, d);
    return d;
  }

  /**
   * An update (or a join) refused: say why and end the connection, so the client rejoins with a
   * fresh copy. Its own copy kept the refused change and would stay out of step ("Saving…").
   */
  private refuse(conn: SiteConn, code: DocErrorCode): void {
    conn.send({ t: "error", code });
    conn.close();
  }

  /** Refuse a member: `not_found`, close the stream, and forget the connection here at once. */
  private evict(d: LiveDoc, c: Member): void {
    c.conn.send({ t: "error", code: "not_found" });
    c.conn.close();
    this.limits.delete(c.conn.key);
    d.conns.delete(c.conn.key);
    d.peers.delete(c.conn.key);
    if (!d.conns.size) {
      this.destroy(d);
      return;
    }
    void this.publish(d, { t: "peer_left", key: c.conn.key }).catch(() => undefined);
  }

  private destroy(d: LiveDoc): void {
    if (d.timer) clearInterval(d.timer);
    d.timer = null;
    this.relay.unwatch(d.key);
    this.docs.delete(d.key);
    d.doc.destroy();
  }

  private sweep(d: LiveDoc): void {
    const now = this.now();
    const stale: Member[] = [];
    for (const c of d.conns.values())
      if (now - c.admittedAt > READMIT_MS + 2 * HEARTBEAT_MS) stale.push(c);
    for (const c of stale) this.evict(d, c);
  }

  /** Once a minute, as the member: still admitted? Refused (or unreachable): out. */
  private async readmit(d: LiveDoc, c: Member): Promise<boolean> {
    const now = this.now();
    if (now - c.admittedAt < READMIT_MS) return true;
    if (!d.conns.has(c.conn.key)) return false;
    let ok = false;
    let readOnly = false;
    try {
      const r = await this.store.access();
      ok = r.readable;
      readOnly = r.readOnly === true;
    } catch {
      ok = false;
    }
    if (ok) {
      c.admittedAt = now;
      // The academy's status moves with the minute: a stream that became read-only stops editing
      // (and one that was lifted can edit again) without a reconnect.
      c.readOnly = readOnly;
      return true;
    }
    this.evict(d, c);
    return false;
  }

  private async mark(d: LiveDoc, force: boolean): Promise<void> {
    const now = this.now();
    if (!force && now - d.lastMark < LIVE_MARK_MS) return;
    d.lastMark = now;
    await this.marks.mark(d.key).catch(() => undefined);
    // The room's sequence expires when idle: a head below what this copy has seen means it
    // restarted, and the cursor would wait for numbers the counter already passed.
    const head = await this.relay.current(d.key).catch(() => null);
    if (head !== null && head < d.high) this.restarted(d);
  }

  private async update(d: LiveDoc, c: Member, lim: ConnLimits, update: string): Promise<void> {
    const size = base64Bytes(update);
    if (size > MAX_UPDATE_BYTES) return this.refuse(c.conn, "too_large");
    if (!lim.updates.take(this.now())) return this.refuse(c.conn, "rate_limited");
    if (d.approxBytes + size > MAX_DOC_BYTES) {
      // The estimate only grows; re-measure before refusing.
      d.approxBytes = Y.encodeStateAsUpdate(d.doc).length;
      if (d.approxBytes + size > MAX_DOC_BYTES) return this.refuse(c.conn, "too_large");
    }
    try {
      Y.applyUpdate(d.doc, fromBase64(update), c.conn.key);
    } catch {
      return this.refuse(c.conn, "invalid");
    }
    d.approxBytes += size;
    d.dirty = true;
    d.dirtyBy = c.conn.key;
    await this.publish(d, { t: "update", update, from: c.conn.key });
    await this.maybePersist(d, c);
  }

  private async publish(d: LiveDoc, ev: SiteEvent): Promise<void> {
    try {
      const r = await this.relay.publish(d.key, ev);
      // A sequence below what was delivered: it restarted (its key expired) and the relay did not
      // buffer this event for our sockets. Confirm against the head, rewind, and deliver it here.
      if (r.seq < d.high && (await this.relay.current(d.key)) < d.high) {
        this.restarted(d);
        this.deliver(d.key, r.seq, ev);
      }
      if (!r.fannedOut)
        for (const { conn } of d.conns.values()) conn.send({ t: "degraded", mode: "partial" });
    } catch (e) {
      // Cache down: this instance's connections still get it directly.
      warn("site-sync relay unavailable", { error: String(e) });
      this.deliver(d.key, 0, ev);
    }
  }

  /** The room's sequence restarted: replay from its start (own entries are skipped by the relay). */
  private restarted(d: LiveDoc): void {
    d.high = 0;
    this.relay.rewind(d.key, 0);
  }

  /** Due, and this member's request may run it (the one whose edit is waiting, if still here). */
  private async maybePersist(d: LiveDoc, c: Member): Promise<void> {
    if (!d.dirty || this.now() - d.lastPersist < PERSIST_EVERY_MS) return;
    if (d.dirtyBy && d.dirtyBy !== c.conn.key && d.conns.has(d.dirtyBy)) return;
    await this.persist(d);
  }

  private async persist(d: LiveDoc): Promise<void> {
    d.dirty = false;
    d.lastPersist = this.now();
    let r: SiteSave;
    try {
      const state = Y.encodeStateAsUpdate(d.doc);
      d.approxBytes = state.length;
      r = await this.store.save(toBase64(state));
    } catch (e) {
      d.dirty = true;
      warn("site live snapshot failed; will retry", {
        tenant: d.key,
        code: (e as { code?: string }).code ?? "unknown",
      });
      return;
    }
    // A draft saved elsewhere, folded in by marketing: every copy and member gets it.
    if (base64Bytes(r.lack) > 2)
      await this.publish(d, { t: "update", update: r.lack, from: STORE });
    if (r.problem)
      await this.publish(d, { t: "refused", code: r.problem.code, problem: r.problem.message });
    else if (r.current) await this.publish(d, { t: "saved", version: r.version, sv: r.sv });
    // Someone saved the draft first: the next snapshot folds theirs in and tries again.
    else d.dirty = true;
  }
}

/** Two state vectors (base64 of the stored one) describe the same set of edits. */
function sameVector(a: Uint8Array, savedSv: string): boolean {
  try {
    const x = Y.decodeStateVector(a);
    const y = Y.decodeStateVector(fromBase64(savedSv));
    if (x.size !== y.size) return false;
    for (const [client, clock] of x) if (y.get(client) !== clock) return false;
    return true;
  } catch {
    return false;
  }
}
