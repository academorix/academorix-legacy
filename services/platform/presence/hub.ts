// Academorix file contract:
// Purpose: hub, part of this unit.
// Boundary: what hub declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import {
  HEARTBEAT_MS,
  StateCoalescer,
  WindowLimiter,
  colourFor,
  isContentFree,
  parseRoom,
  truncateParticipants,
  type AgentState,
  type ParticipantWire,
  type PresenceClientMessage,
  type PresenceState,
  type RoomId,
  type RoomType,
} from "@academorix/collaboration";
import { error, warn } from "encore.dev/log";
import type { StringSetKeyspace, StructKeyspace } from "encore.dev/storage/cache";

import type { RoomRelay } from "../../lib/realtime/relay";
import type { ParticipantKey, ParticipantValue } from "./cache";

/*
 * The presence hub of one instance: its connections, the Rooms they joined, and the rules of
 * spec 047 Phase 1. Transport-free (the stream handler feeds it frames; tests drive it with
 * fake connections and two hubs sharing the real cache to stand in for two instances).
 *
 *   join       admit (owner's read check, tenant from AuthData) → participant + member in the
 *              cache → publish `joined` → snapshot at the join's seq (first 5 + total over 50)
 *   heartbeat  re-admit `READMIT_TYPES` Rooms last admitted over a minute ago (refused → leave +
 *              `not_found`), then refresh the TTLs of every Room of the connection
 *   state      coalesced to ≤ 10/s, then the latest once per second; > 100/s → rate_limited
 *   leave      remove + publish `left` (only the instance whose SREM removed it publishes)
 *   sweep      every 10 s: members without a live participant key are removed → `left` (1.5)
 *   agent      ADR 0039: the member's own AI in a Room the connection already joined (refused
 *              before the join and while `ai.studio.liveParticipant` is off, as `not_found`).
 *              Kept under its own cache key (`<userId>:ai`, same 30 s TTL, refreshed by the
 *              member's heartbeats); it leaves with the member, the socket, or `off` (Stop).
 */

export interface Conn {
  id: string;
  tenantId: string;
  userId: string;
  name: string;
  send(m: PresenceOutFrame): void;
}

/** The flat outbound frame (what the endpoint declares). */
export interface PresenceOutFrame {
  t: string;
  room?: string;
  seq?: number;
  participants?: ParticipantValue[];
  participant?: ParticipantValue;
  truncated?: boolean;
  total?: number;
  version?: number;
  by?: string;
  mode?: string;
  code?: string;
  userId?: string;
}

/** What travels through the relay (seq is added on delivery). */
export type RoomEvent =
  | { t: "joined" | "left" | "state"; room: RoomId; participant: ParticipantWire }
  | { t: "record_changed"; room: RoomId; version: number; by: string };

export interface HubDeps {
  relay: RoomRelay<RoomEvent>;
  participants: StructKeyspace<ParticipantKey, ParticipantValue>;
  members: StringSetKeyspace<{ tenant: string; room: string }>;
  /** Read permission on the record, evaluated as the connection's Member. */
  admit(type: RoomType, id: string): Promise<boolean>;
  /**
   * Whether this connection's Member may show an AI participant (`ai.studio.liveParticipant`,
   * evaluated as the Member). Absent = never.
   */
  agentAllowed?(): Promise<boolean>;
  now?(): number;
  /** How long an admission holds before the next heartbeat asks again (default `READMIT_MS`). */
  readmitMs?: number;
}

/** A joined Room is re-admitted at most this often (plan sites-builder §3: a removed permission drops the member). */
export const READMIT_MS = 60_000;

/**
 * The Room types re-admitted on the heartbeat. Only the Website editor's room today (it ships
 * behind `sites.builder`): the other Rooms keep their join-time admission exactly as before, so
 * their owners' checks see no new load. Another type opts in by being added here.
 */
export const READMIT_TYPES: ReadonlySet<RoomType> = new Set<RoomType>(["site"]);

interface JoinedRoom {
  /** Events at or below this seq are already reflected in the snapshot. */
  joinedSeq: number;
  /** Events that arrived while the snapshot was being built. */
  pending: PresenceOutFrame[] | null;
  state: PresenceState;
  coalescer: StateCoalescer<PresenceState>;
  flushTimer: ReturnType<typeof setTimeout> | null;
  /** The Member's AI in this Room (ADR 0039); `off` = none. */
  agent: AgentState;
  /** When the owner last said yes (the hub's clock). */
  admittedAt: number;
  /** Dropped for a lapsed admission; nothing more is sent while its leave completes (M4). */
  evicted?: boolean;
}

interface ConnState {
  conn: Conn;
  rooms: Map<RoomId, JoinedRoom>;
  frames: WindowLimiter;
  degradedSent: boolean;
  /** `ai.studio.liveParticipant` for this Member, read once on the first agent frame. */
  agentAllowed: Promise<boolean> | null;
}

export const roomKey = (tenant: string, room: RoomId) => `${tenant}/${room}`;

/** The member-set / cache id of a Member's AI (never a real user id: public ids have no dot). */
const AGENT_SUFFIX = ".ai";
export const agentMemberId = (userId: string) => `${userId}${AGENT_SUFFIX}`;
const memberOf = (id: string) => ({
  userId: id.endsWith(AGENT_SUFFIX) ? id.slice(0, -AGENT_SUFFIX.length) : id,
  agent: id.endsWith(AGENT_SUFFIX),
});

const splitKey = (key: string): { tenant: string; room: RoomId } => {
  const i = key.indexOf("/");
  return { tenant: key.slice(0, i), room: key.slice(i + 1) as RoomId };
};

export class PresenceHub {
  private conns = new Map<string, ConnState>();
  private byRoom = new Map<string, Set<string>>();
  /** Last known identity per (room key, user): `left` after a TTL expiry still names them. */
  private known = new Map<string, Map<string, ParticipantWire>>();
  private sweeper: ReturnType<typeof setInterval> | null = null;
  private readonly now: () => number;

  constructor(private readonly d: HubDeps) {
    this.now = d.now ?? Date.now;
  }

  open(conn: Conn): void {
    this.conns.set(conn.id, {
      conn,
      rooms: new Map(),
      frames: new WindowLimiter(50),
      degradedSent: false,
      agentAllowed: null,
    });
    conn.send({ t: "hello", userId: conn.userId });
    if (!this.sweeper) {
      this.sweeper = setInterval(() => void this.sweep(), HEARTBEAT_MS);
      (this.sweeper as { unref?: () => void }).unref?.();
    }
  }

  async handle(connId: string, m: PresenceClientMessage): Promise<void> {
    const c = this.conns.get(connId);
    if (!c || !c.frames.take(this.now())) return;
    // Every frame asks the owners of `READMIT_TYPES` rooms again when a minute has passed (M4),
    // not only the heartbeat: a client that never heartbeats is checked all the same. Other
    // rooms are not asked (readmit skips them), so their owners see no new load.
    if (m.t !== "heartbeat") await this.readmit(c);
    switch (m.t) {
      case "join":
        return this.join(c, m.room);
      case "leave":
        return this.leave(c, m.room);
      case "state":
        return this.state(c, m.room, m.state);
      case "agent":
        return this.agent(c, m.room, m.state);
      case "heartbeat":
        return this.heartbeat(c);
    }
  }

  async close(connId: string): Promise<void> {
    const c = this.conns.get(connId);
    if (!c) return;
    for (const room of c.rooms.keys()) await this.leave(c, room);
    this.conns.delete(connId);
    if (!this.conns.size && this.sweeper) {
      clearInterval(this.sweeper);
      this.sweeper = null;
    }
  }

  /** Forward an owner's `record-changed` into the Room (2.6). */
  async recordChanged(tenantId: string, room: RoomId, version: number, by: string): Promise<void> {
    await this.d.relay.publish(roomKey(tenantId, room), {
      t: "record_changed",
      room,
      version,
      by,
    });
  }

  /** The relay's delivery callback: send to this instance's connections in the Room. */
  deliver = (key: string, seq: number, ev: RoomEvent): void => {
    if (ev.t !== "record_changed") this.remember(key, ev.participant, ev.t === "left");
    const frame: PresenceOutFrame = { ...ev, seq };
    if (!isContentFree(frame)) {
      error("presence event with record content dropped", { t: ev.t });
      return;
    }
    // A connection in a re-admitted room that has not been admitted for a minute and two
    // heartbeats is dropped here, whatever it sends (M4): a client that went silent after losing
    // access must not keep receiving the room's names and states. Other rooms are untouched.
    const parsed = parseRoom(ev.room);
    const readmits = !!parsed && READMIT_TYPES.has(parsed.type);
    const limit = (this.d.readmitMs ?? READMIT_MS) + 2 * HEARTBEAT_MS;
    const now = this.now();
    for (const id of this.byRoom.get(key) ?? []) {
      const c = this.conns.get(id);
      const r = c?.rooms.get(ev.room);
      if (!c || !r || r.evicted) continue;
      if (readmits && now - r.admittedAt > limit) {
        // Marked at once: the leave below awaits the cache before the member is removed.
        r.evicted = true;
        c.conn.send({ t: "error", room: ev.room, code: "not_found" });
        void this.leave(c, ev.room);
        continue;
      }
      if (seq <= r.joinedSeq) continue;
      if (r.pending) r.pending.push(frame);
      else c.conn.send(frame);
    }
  };

  /** Remove members whose heartbeat lapsed (any instance may run it; SREM decides who reports). */
  async sweep(): Promise<void> {
    for (const key of this.d.relay.watched()) {
      const { tenant, room } = splitKey(key);
      try {
        const ids = await this.d.members.items({ tenant, room });
        if (!ids.length) continue;
        const alive = await this.d.participants.multiGet(
          ...ids.map((user) => ({ tenant, room, user })),
        );
        for (let i = 0; i < ids.length; i++) {
          if (alive[i]) continue;
          const user = ids[i]!;
          if ((await this.d.members.remove({ tenant, room }, user)) !== 1) continue;
          await this.publish(key, {
            t: "left",
            room,
            participant: this.known.get(key)?.get(user) ?? {
              userId: memberOf(user).userId,
              name: "",
              avatarRef: null,
              colour: colourFor(memberOf(user).userId),
              state: "viewing",
              agent: memberOf(user).agent,
            },
          });
        }
      } catch (e) {
        warn("presence sweep failed", { error: String(e) });
      }
    }
  }

  // --- internals ---------------------------------------------------------------------------

  private participant(c: ConnState, state: PresenceState): ParticipantWire {
    return {
      userId: c.conn.userId,
      name: c.conn.name,
      avatarRef: null,
      colour: colourFor(c.conn.userId),
      state,
      agent: false,
    };
  }

  /** "Academorix AI for <name>": the Member's identity, `agent: true`, working = editing. */
  private agentParticipant(c: ConnState, state: AgentState): ParticipantWire {
    return {
      ...this.participant(c, state === "working" ? "editing" : "viewing"),
      agent: true,
    };
  }

  private remember(key: string, p: ParticipantWire, gone: boolean): void {
    let m = this.known.get(key);
    if (!m) this.known.set(key, (m = new Map()));
    const id = p.agent ? agentMemberId(p.userId) : p.userId;
    if (gone) m.delete(id);
    else m.set(id, p);
  }

  private async publish(key: string, ev: RoomEvent): Promise<number> {
    const r = await this.d.relay.publish(key, ev);
    if (!r.fannedOut) this.markDegraded(key);
    return r.seq;
  }

  private markDegraded(key: string): void {
    for (const id of this.byRoom.get(key) ?? []) {
      const c = this.conns.get(id);
      if (c && !c.degradedSent) {
        c.degradedSent = true;
        c.conn.send({ t: "degraded", mode: "partial" });
      }
    }
  }

  private async join(c: ConnState, room: RoomId): Promise<void> {
    if (c.rooms.has(room)) return;
    const parsed = parseRoom(room);
    let admitted = false;
    try {
      admitted = !!parsed && (await this.d.admit(parsed.type, parsed.id));
    } catch {
      admitted = false;
    }
    // Another tenant's record, an unknown one and one without read permission look the same.
    if (!admitted) return c.conn.send({ t: "error", room, code: "not_found" });
    if (!this.conns.has(c.conn.id) || c.rooms.has(room)) return;

    const tenant = c.conn.tenantId;
    const key = roomKey(tenant, room);
    const me = this.participant(c, "viewing");
    const joined: JoinedRoom = {
      joinedSeq: Number.POSITIVE_INFINITY,
      pending: [],
      state: "viewing",
      coalescer: new StateCoalescer(),
      flushTimer: null,
      agent: "off",
      admittedAt: this.now(),
    };
    let seq: number;
    try {
      await this.d.participants.set({ tenant, room, user: me.userId }, me);
      await this.d.members.add({ tenant, room }, me.userId);
      if (!this.d.relay.watched().includes(key))
        this.d.relay.watch(key, (await this.d.relay.current(key)) + 1);
      c.rooms.set(room, joined);
      let set = this.byRoom.get(key);
      if (!set) this.byRoom.set(key, (set = new Set()));
      set.add(c.conn.id);
      seq = await this.publish(key, { t: "joined", room, participant: me });
      joined.joinedSeq = seq;
    } catch (e) {
      warn("presence join failed (cache)", { error: String(e) });
      this.drop(c, room);
      return c.conn.send({ t: "error", room, code: "unavailable" });
    }

    const snap = await this.snapshot(tenant, room).catch(() => [me]);
    const t = truncateParticipants(snap);
    c.conn.send({ t: "snapshot", room, seq, ...t });
    const pending = joined.pending ?? [];
    joined.pending = null;
    for (const f of pending) c.conn.send(f);
  }

  private async snapshot(tenant: string, room: RoomId): Promise<ParticipantWire[]> {
    const ids = await this.d.members.items({ tenant, room });
    const vals = ids.length
      ? await this.d.participants.multiGet(...ids.map((user) => ({ tenant, room, user })))
      : [];
    return vals
      .filter((v): v is ParticipantValue => !!v)
      .sort(
        (a, b) =>
          a.name.localeCompare(b.name) ||
          a.userId.localeCompare(b.userId) ||
          Number(a.agent) - Number(b.agent),
      );
  }

  private drop(c: ConnState, room: RoomId): void {
    const r = c.rooms.get(room);
    if (r?.flushTimer) clearTimeout(r.flushTimer);
    c.rooms.delete(room);
    const key = roomKey(c.conn.tenantId, room);
    const set = this.byRoom.get(key);
    set?.delete(c.conn.id);
    if (set && !set.size) {
      this.byRoom.delete(key);
      this.known.delete(key);
      this.d.relay.unwatch(key);
    }
  }

  private async leave(c: ConnState, room: RoomId): Promise<void> {
    if (!c.rooms.has(room)) return;
    // The Member's AI leaves with them (ADR 0039).
    await this.agentOff(c, room);
    const tenant = c.conn.tenantId;
    const key = roomKey(tenant, room);
    const me = this.participant(c, c.rooms.get(room)!.state);
    // The same user in another tab on this instance keeps the Participant alive.
    const twin = [...(this.byRoom.get(key) ?? [])].some(
      (id) => id !== c.conn.id && this.conns.get(id)?.conn.userId === me.userId,
    );
    try {
      if (!twin) {
        await this.d.participants.delete({ tenant, room, user: me.userId });
        if ((await this.d.members.remove({ tenant, room }, me.userId)) === 1)
          await this.publish(key, { t: "left", room, participant: me });
      }
    } catch (e) {
      warn("presence leave failed (cache); the TTL will expire it", { error: String(e) });
    }
    this.drop(c, room);
  }

  /**
   * Ask each `READMIT_TYPES` Room's owner again once a minute. It runs on the member's own
   * heartbeat frame, inside their stream handler, so the owner's check is made as them (a shared
   * timer would run under whichever connection started it). Refused, or the owner unreachable:
   * the member leaves the Room and gets the same `not_found` as a refused join.
   */
  private async readmit(c: ConnState): Promise<void> {
    const every = this.d.readmitMs ?? READMIT_MS;
    const now = this.now();
    // A copy: `leave` deletes from `c.rooms` while this loop runs.
    for (const [room, r] of Array.from(c.rooms)) {
      if (now - r.admittedAt < every) continue;
      const parsed = parseRoom(room);
      if (parsed && !READMIT_TYPES.has(parsed.type)) continue;
      let admitted = false;
      try {
        admitted = !!parsed && (await this.d.admit(parsed.type, parsed.id));
      } catch {
        admitted = false;
      }
      if (admitted) {
        r.admittedAt = now;
        continue;
      }
      await this.leave(c, room);
      c.conn.send({ t: "error", room, code: "not_found" });
    }
  }

  private async heartbeat(c: ConnState): Promise<void> {
    await this.readmit(c);
    const tenant = c.conn.tenantId;
    for (const [room, r] of c.rooms) {
      try {
        await this.d.participants.set(
          { tenant, room, user: c.conn.userId },
          this.participant(c, r.state),
        );
        await this.d.members.add({ tenant, room }, c.conn.userId);
        if (r.agent !== "off") {
          const id = agentMemberId(c.conn.userId);
          await this.d.participants.set(
            { tenant, room, user: id },
            this.agentParticipant(c, r.agent),
          );
          await this.d.members.add({ tenant, room }, id);
        }
      } catch {
        // cache down: the participant will lapse; the client sees it on reconnect
      }
    }
  }

  private async state(c: ConnState, room: RoomId, state: PresenceState): Promise<void> {
    const r = c.rooms.get(room);
    if (!r) return;
    const d = r.coalescer.offer(state, this.now());
    if (d.action === "reject") return c.conn.send({ t: "error", room, code: "rate_limited" });
    if (d.action === "send") return this.applyState(c, room, d.state);
    if (!r.flushTimer)
      r.flushTimer = setTimeout(
        () => {
          r.flushTimer = null;
          const s = r.coalescer.flush(this.now());
          if (s && c.rooms.get(room) === r) void this.applyState(c, room, s);
        },
        Math.max(0, d.flushAt - this.now()),
      );
  }

  private async applyState(c: ConnState, room: RoomId, state: PresenceState): Promise<void> {
    const r = c.rooms.get(room);
    if (!r) return;
    r.state = state;
    const me = this.participant(c, state);
    const tenant = c.conn.tenantId;
    try {
      await this.d.participants.set({ tenant, room, user: me.userId }, me);
      await this.publish(roomKey(tenant, room), { t: "state", room, participant: me });
    } catch (e) {
      warn("presence state failed (cache)", { error: String(e) });
    }
  }

  // --- the Member's AI (ADR 0039) ------------------------------------------------------------

  private async agent(c: ConnState, room: RoomId, state: AgentState): Promise<void> {
    const r = c.rooms.get(room);
    // Only for a Room this connection joined, only on a board, only with the flag on.
    if (!r || parseRoom(room)?.type !== "board")
      return c.conn.send({ t: "error", room, code: "not_found" });
    if (state === "off") return this.agentOff(c, room);
    if (!c.agentAllowed)
      c.agentAllowed = (this.d.agentAllowed?.() ?? Promise.resolve(false)).catch(() => false);
    if (!(await c.agentAllowed)) return c.conn.send({ t: "error", room, code: "not_found" });
    if (c.rooms.get(room) !== r || r.agent === state) return;
    const first = r.agent === "off";
    r.agent = state;
    const tenant = c.conn.tenantId;
    const id = agentMemberId(c.conn.userId);
    const me = this.agentParticipant(c, state);
    try {
      await this.d.participants.set({ tenant, room, user: id }, me);
      if (first) await this.d.members.add({ tenant, room }, id);
      await this.publish(roomKey(tenant, room), {
        t: first ? "joined" : "state",
        room,
        participant: me,
      });
    } catch (e) {
      warn("presence agent failed (cache)", { error: String(e) });
    }
  }

  private async agentOff(c: ConnState, room: RoomId): Promise<void> {
    const r = c.rooms.get(room);
    if (!r || r.agent === "off") return;
    const me = this.agentParticipant(c, r.agent);
    r.agent = "off";
    const tenant = c.conn.tenantId;
    const id = agentMemberId(c.conn.userId);
    try {
      await this.d.participants.delete({ tenant, room, user: id });
      if ((await this.d.members.remove({ tenant, room }, id)) === 1)
        await this.publish(roomKey(tenant, room), { t: "left", room, participant: me });
    } catch (e) {
      warn("presence agent leave failed (cache); the TTL will expire it", { error: String(e) });
    }
  }
}
