import {
  parseRoom,
  participantKey,
  type AgentState,
  type ParticipantWire,
  type PresenceClientMessage,
  type PresenceServerMessage,
  type PresenceState,
  type RoomId,
} from "../protocol/protocol";
import { HEARTBEAT_MS, SeqGate } from "../protocol/rules";
import { Reconnector, type SocketOpener } from "../protocol/socket";

/*
 * The client side of `/presence` (Phase 1): one connection per app session, any number of
 * Rooms. It joins on subscribe, re-joins every Room after a reconnect, heartbeats every 10 s,
 * sends `viewing` / `editing`, and keeps a per-Room view the UI renders. While the socket is
 * down every Room reads `unknown` (1.7); a `degraded` frame turns joined Rooms `partial` (3.4).
 */

export type PresenceStatus = "unknown" | "live" | "partial" | "unavailable";

export interface RoomChange {
  version: number;
  by: string;
  seq: number;
}

export interface RoomView {
  status: PresenceStatus;
  /** Everyone else in the Room (the caller is filtered out; AI participants are in `agents`). */
  others: ParticipantWire[];
  /**
   * "Academorix AI for <name>" participants in the Room (ADR 0039), the caller's own included:
   * the header shows each while it works. Never in `others`, so soft-lock and "collaborating"
   * stay about people.
   */
  agents: ParticipantWire[];
  /** All participants including the caller (the server's count when truncated). */
  total: number;
  truncated: boolean;
  /** The latest `record_changed` seen while joined, if any. */
  lastChange: RoomChange | null;
  /** The latest join / leave, for the live region. */
  /** `agent`: the event is "Academorix AI for <name>" (ADR 0039), announced as such. */
  lastEvent: { kind: "joined" | "left"; name: string; seq: number; agent?: boolean } | null;
}

const EMPTY: RoomView = {
  status: "unknown",
  others: [],
  agents: [],
  total: 0,
  truncated: false,
  lastChange: null,
  lastEvent: null,
};

type Listener = (v: RoomView) => void;

interface RoomEntry {
  refs: number;
  state: PresenceState;
  /** This member's AI in the Room (ADR 0039); `off` = none. */
  agent: AgentState;
  view: RoomView;
  all: Map<string, ParticipantWire>;
  listeners: Set<Listener>;
}

export class PresenceSession {
  private rooms = new Map<RoomId, RoomEntry>();
  private conn: Reconnector;
  private self: string | null = null;
  private seq = new SeqGate();
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private started = false;

  constructor(open: SocketOpener, path = "/presence") {
    this.conn = new Reconnector(open, path, {
      open: () => this.onOpen(),
      message: (d) => this.onMessage(d as PresenceServerMessage),
      down: (final) => this.onDown(final),
    });
  }

  /** Join `room` while the returned function has not been called (ref-counted). */
  join(room: RoomId, listener: Listener): () => void {
    let e = this.rooms.get(room);
    if (!e) {
      e = {
        refs: 0,
        state: "viewing",
        agent: "off",
        view: EMPTY,
        all: new Map(),
        listeners: new Set(),
      };
      this.rooms.set(room, e);
      this.send({ t: "join", room });
    }
    e.refs++;
    e.listeners.add(listener);
    listener(e.view);
    if (!this.started) {
      this.started = true;
      this.conn.start();
    }
    const entry = e;
    return () => {
      entry.listeners.delete(listener);
      if (--entry.refs > 0) return;
      this.rooms.delete(room);
      this.seq.forget(room);
      this.send({ t: "leave", room });
    };
  }

  /** `editing` on the first dirty field (2.1), back to `viewing` after save / discard. */
  setState(room: RoomId, state: PresenceState): void {
    const e = this.rooms.get(room);
    if (!e || e.state === state) return;
    e.state = state;
    this.send({ t: "state", room, state });
  }

  /**
   * Show / update / remove this member's AI in a Room they joined (ADR 0039). The server
   * refuses it before the join, and while `ai.studio.liveParticipant` is off.
   */
  setAgent(room: RoomId, state: AgentState): void {
    const e = this.rooms.get(room);
    if (!e || e.agent === state) return;
    e.agent = state;
    this.send({ t: "agent", room, state });
  }

  view(room: RoomId): RoomView {
    return this.rooms.get(room)?.view ?? EMPTY;
  }

  close(): void {
    this.stopHeartbeat();
    this.conn.stop();
    this.started = false;
  }

  // --- internals ---------------------------------------------------------------------------

  private send(m: PresenceClientMessage): void {
    this.conn.send(m);
  }

  private onOpen(): void {
    for (const [room, e] of this.rooms) {
      this.send({ t: "join", room });
      if (e.state !== "viewing") this.send({ t: "state", room, state: e.state });
      if (e.agent !== "off") this.send({ t: "agent", room, state: e.agent });
    }
    this.stopHeartbeat();
    this.heartbeat = setInterval(() => this.send({ t: "heartbeat" }), HEARTBEAT_MS);
  }

  private onDown(final: boolean): void {
    this.stopHeartbeat();
    for (const [room, e] of this.rooms) {
      this.seq.forget(room);
      e.all.clear();
      this.update(room, e, {
        ...EMPTY,
        status: final ? "unavailable" : "unknown",
        lastChange: e.view.lastChange,
      });
    }
  }

  private stopHeartbeat(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
  }

  private onMessage(m: PresenceServerMessage): void {
    if (!m || typeof m !== "object") return;
    if (m.t === "hello") {
      this.self = m.userId;
      return;
    }
    if (m.t === "degraded") {
      for (const [room, e] of this.rooms)
        if (e.view.status === "live") this.update(room, e, { ...e.view, status: "partial" });
      return;
    }
    if (!parseRoom(m.room)) return;
    const e = this.rooms.get(m.room);
    if (!e) return;
    switch (m.t) {
      case "error":
        this.update(m.room, e, {
          ...EMPTY,
          status: m.code === "rate_limited" ? e.view.status : "unavailable",
        });
        return;
      case "snapshot":
        this.seq.reset(m.room, m.seq);
        e.all = new Map(m.participants.map((p) => [participantKey(p), p]));
        this.update(m.room, e, {
          ...this.derive(e, m.total, m.truncated),
          status: "live",
          lastChange: e.view.lastChange,
          lastEvent: null,
        });
        return;
      case "joined":
      case "left":
      case "state": {
        if (!this.seq.pass(m.room, m.seq)) return;
        const before = e.all.size;
        if (m.t === "left") e.all.delete(participantKey(m.participant));
        else e.all.set(participantKey(m.participant), m.participant);
        const delta = e.all.size - before;
        const total = Math.max(e.all.size, e.view.total + delta);
        const isSelf = m.participant.userId === this.self && !m.participant.agent;
        this.update(m.room, e, {
          ...this.derive(e, total, e.view.truncated),
          status: e.view.status === "unknown" ? "live" : e.view.status,
          lastChange: e.view.lastChange,
          lastEvent:
            m.t === "state" || isSelf
              ? e.view.lastEvent
              : {
                  kind: m.t,
                  name: m.participant.name,
                  seq: m.seq,
                  ...(m.participant.agent ? { agent: true } : {}),
                },
        });
        return;
      }
      case "record_changed":
        if (!this.seq.pass(m.room, m.seq)) return;
        this.update(m.room, e, {
          ...e.view,
          lastChange: { version: m.version, by: m.by, seq: m.seq },
        });
        return;
    }
  }

  private derive(e: RoomEntry, total: number, truncated: boolean) {
    const all = [...e.all.values()];
    const others = all.filter((p) => !p.agent && p.userId !== this.self);
    const agents = all.filter((p) => p.agent);
    return { others, agents, total, truncated };
  }

  private update(_room: RoomId, e: RoomEntry, view: RoomView): void {
    e.view = view;
    for (const l of e.listeners) l(view);
  }
}
