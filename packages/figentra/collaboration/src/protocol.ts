/*
 * Wire protocol for spec 047 (collaboration). Two streams, both `api.streamInOut` in the one
 * Encore app:
 *
 *   /presence               one per client: join Rooms, heartbeat, viewing / editing, and
 *                           receive Presence Events (Phase 1)
 *   /studio/sync/:boardId   one per open Live Board: Yjs sync + awareness (Phase 2)
 *
 * The unions below are the client's view. The services declare flat, Encore-parseable twins of
 * the same JSON (every field optional but `t`) and narrow them with `parse*` here, so a malformed
 * frame is dropped in one place.
 */

/** Participant state in a Room. */
export const PRESENCE_STATES = ["viewing", "editing"] as const;
export type PresenceState = (typeof PRESENCE_STATES)[number];

/**
 * Academorix AI on a Live Board (ADR 0039): what the member's editor says its AI is doing.
 * `working` / `idle` show the AI participant (`editing` / `viewing` on the wire); `off` removes it.
 */
export const AGENT_STATES = ["working", "idle", "off"] as const;
export type AgentState = (typeof AGENT_STATES)[number];

/**
 * Record types a Room can be about. Studio documents are admitted today (studio's access
 * check); the rest are listed so the room id grammar is stable — the presence service answers
 * `not_found` for a type whose owner has no access check yet.
 */
export const ROOM_TYPES = [
  "board",
  "plan",
  "lineup",
  "athlete",
  "household",
  "session",
  "register",
  "invoice",
  "thread",
  /** The academy website being edited: `site:<tenant id>`, admitted by marketing (sites-builder §3). */
  "site",
] as const;
export type RoomType = (typeof ROOM_TYPES)[number];

/** `<type>:<publicId>`, e.g. `board:brd_01J…`. Never carries the tenant: that is AuthData's. */
export type RoomId = `${RoomType}:${string}`;

const PUBLIC_ID = /^[a-z]{2,6}_[A-Za-z0-9]{6,40}$/;

export function roomId(type: RoomType, id: string): RoomId {
  return `${type}:${id}`;
}

/** `{ type, id }`, or null for anything that is not a well-formed room id. */
export function parseRoom(room: unknown): { type: RoomType; id: string } | null {
  if (typeof room !== "string" || room.length > 64) return null;
  const i = room.indexOf(":");
  if (i < 0) return null;
  const type = room.slice(0, i);
  const id = room.slice(i + 1);
  if (!(ROOM_TYPES as readonly string[]).includes(type) || !PUBLIC_ID.test(id)) return null;
  return { type: type as RoomType, id };
}

// --- presence -------------------------------------------------------------------------------

export interface ParticipantWire {
  userId: string;
  name: string;
  avatarRef: string | null;
  /** Index into the client's participant palette (0–7). */
  colour: number;
  state: PresenceState;
  /**
   * True for "Academorix AI for <name>" (ADR 0039): the AI a member runs in their own editor.
   * It carries the member's userId and name; clients key it apart (`participantKey`) and draw
   * it with the AI mark in lime. `state` is `editing` while it works, `viewing` while idle.
   */
  agent: boolean;
}

/** One entry per participant: a member and their AI share a userId, never a key. */
export const participantKey = (p: Pick<ParticipantWire, "userId" | "agent">): string =>
  p.agent ? `${p.userId}:ai` : p.userId;

export type PresenceClientMessage =
  | { t: "join"; room: RoomId }
  | { t: "leave"; room: RoomId }
  | { t: "state"; room: RoomId; state: PresenceState }
  /** The member's AI in a Room they already joined (ADR 0039); refused otherwise. */
  | { t: "agent"; room: RoomId; state: AgentState }
  | { t: "heartbeat" };

export type PresenceServerMessage =
  /** First frame on a connection: who the server took this socket to be. */
  | { t: "hello"; userId: string }
  | {
      t: "snapshot";
      room: RoomId;
      seq: number;
      participants: ParticipantWire[];
      truncated: boolean;
      total: number;
    }
  | { t: "joined" | "left" | "state"; room: RoomId; seq: number; participant: ParticipantWire }
  | { t: "record_changed"; room: RoomId; seq: number; version: number; by: string }
  | { t: "degraded"; mode: "partial" }
  | { t: "error"; room: RoomId; code: PresenceErrorCode };

export type PresenceErrorCode = "not_found" | "rate_limited" | "unavailable";

/** The flat shape both directions travel as (what the Encore endpoint declares). */
export interface FlatMessage {
  t: string;
  [k: string]: unknown;
}

/** Narrow an inbound presence frame; null = drop it. */
export function parsePresenceClientMessage(m: unknown): PresenceClientMessage | null {
  if (!m || typeof m !== "object") return null;
  const f = m as FlatMessage;
  switch (f.t) {
    case "heartbeat":
      return { t: "heartbeat" };
    case "join":
    case "leave": {
      const r = parseRoom(f["room"]);
      return r ? { t: f.t, room: roomId(r.type, r.id) } : null;
    }
    case "state": {
      const r = parseRoom(f["room"]);
      const s = f["state"];
      if (!r || !(PRESENCE_STATES as readonly unknown[]).includes(s)) return null;
      return { t: "state", room: roomId(r.type, r.id), state: s as PresenceState };
    }
    case "agent": {
      const r = parseRoom(f["room"]);
      const s = f["state"];
      if (!r || !(AGENT_STATES as readonly unknown[]).includes(s)) return null;
      return { t: "agent", room: roomId(r.type, r.id), state: s as AgentState };
    }
    default:
      return null;
  }
}

/**
 * The only keys a Presence Event may carry (criterion 3.5: identity, state, room, version —
 * never record content). `assertPresenceEvent` is the guard the service runs before sending.
 */
export const PRESENCE_EVENT_KEYS: ReadonlySet<string> = new Set([
  "t",
  "room",
  "seq",
  "participant",
  "participants",
  "truncated",
  "total",
  "version",
  "by",
  "mode",
  "code",
  "userId",
]);
export const PARTICIPANT_KEYS: ReadonlySet<string> = new Set([
  "userId",
  "name",
  "avatarRef",
  "colour",
  "state",
  "agent",
]);

export function isContentFree(m: object): boolean {
  for (const [k, v] of Object.entries(m)) {
    if (!PRESENCE_EVENT_KEYS.has(k)) return false;
    const ps = k === "participant" ? [v] : k === "participants" ? (v as unknown[]) : [];
    for (const p of ps)
      if (!p || typeof p !== "object" || Object.keys(p).some((pk) => !PARTICIPANT_KEYS.has(pk)))
        return false;
  }
  return true;
}

// --- live documents (Yjs) ---------------------------------------------------------------------

export interface CursorWire {
  x: number;
  y: number;
}

/**
 * The AI part of a member's awareness (ADR 0039): where their AI is working, in board metres,
 * and the ids of the elements it is drafting on. Ephemeral like the cursor; never persisted,
 * never a draft's content.
 */
export interface AiAwareWire {
  cursor: CursorWire | null;
  drafting: string[];
}

/**
 * Where a member is looking (Follow, CoachStudioLive "People on the board"): the step they are on
 * and the part of the board in view, in board metres. Ephemeral like the cursor; never persisted.
 */
export interface ViewWire {
  /** 0 = the board's start, n = after keyframe n. */
  step: number;
  viewport: { x: number; y: number; w: number; h: number };
}

export interface PeerWire {
  /** One per connection (a Coach with two tabs is two peers). */
  key: string;
  userId: string;
  name: string;
  colour: number;
}

export type DocClientMessage =
  /** Handshake step 1: the client's state vector (base64). */
  | { t: "sync1"; sv: string }
  /** Handshake step 2: what the server lacks, relative to its state vector (base64 update). */
  | { t: "sync2"; update: string }
  | { t: "update"; update: string }
  | {
      t: "aware";
      cursor: CursorWire | null;
      selection: string[];
      ai?: AiAwareWire | null;
      view?: ViewWire | null;
    }
  | { t: "heartbeat" };

export type DocServerMessage =
  | { t: "hello"; self: string; canEdit: boolean; colour: number }
  /** Reply to sync1: the diff the client lacks plus the server's state vector. */
  | { t: "sync2"; update: string; sv: string }
  /** `from`: the sender's peer key (ADR 0039), so a draft can name who changed its element. */
  | { t: "update"; update: string; from?: string }
  | {
      t: "aware";
      peer: PeerWire;
      cursor: CursorWire | null;
      selection: string[];
      ai?: AiAwareWire | null;
      view?: ViewWire | null;
    }
  | { t: "peer_left"; key: string }
  | { t: "degraded"; mode: "partial" }
  /**
   * The owning service stored a snapshot of the document (the website's shared draft, plan
   * sites-builder §18.4): the record's version now and the server's state vector at that moment,
   * so a client knows when its own edits are in the stored record. Live Boards never send it.
   */
  | { t: "saved"; version: number; sv: string }
  /** The owning service refused the latest snapshot (`problem` in words); the record is unchanged. */
  | { t: "refused"; code: string; problem: string | null }
  | { t: "error"; code: DocErrorCode };

/**
 * Why the server refused a document frame or the connection. `signed_out` (ACA-2769): the
 * credential the socket opened with no longer stands (account deleted, key revoked, signed out,
 * removed from the academy); the server closes the socket and the client treats it as a sign-out:
 * it does not reconnect. `unavailable` with a close: reconnect after the usual backoff.
 */
export type DocErrorCode =
  | "not_found"
  | "read_only"
  | "rate_limited"
  | "too_large"
  | "invalid"
  | "unavailable"
  | "signed_out";

const B64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Narrow an inbound document frame; null = drop it. */
export function parseDocClientMessage(m: unknown): DocClientMessage | null {
  if (!m || typeof m !== "object") return null;
  const f = m as FlatMessage;
  const b64 = (v: unknown) => typeof v === "string" && B64.test(v);
  switch (f.t) {
    case "heartbeat":
      return { t: "heartbeat" };
    case "sync1":
      return b64(f["sv"]) ? { t: "sync1", sv: f["sv"] as string } : null;
    case "sync2":
    case "update":
      return b64(f["update"]) ? { t: f.t, update: f["update"] as string } : null;
    case "aware": {
      const c = f["cursor"] as CursorWire | null | undefined;
      const cursor =
        c && typeof c === "object" && Number.isFinite(c.x) && Number.isFinite(c.y)
          ? { x: c.x, y: c.y }
          : null;
      const sel = Array.isArray(f["selection"])
        ? (f["selection"] as unknown[])
            .filter((s): s is string => typeof s === "string" && s.length <= 40)
            .slice(0, 50)
        : [];
      const ai = parseAiAware(f["ai"]);
      const view = parseView(f["view"]);
      return {
        t: "aware",
        cursor,
        selection: sel,
        ...(ai ? { ai } : {}),
        ...(view ? { view } : {}),
      };
    }
    default:
      return null;
  }
}

const ID = (s: unknown): s is string => typeof s === "string" && s.length > 0 && s.length <= 40;

/** The `ai` part of an aware frame: a finite cursor and at most 50 element ids; else null. */
export function parseAiAware(v: unknown): AiAwareWire | null {
  if (!v || typeof v !== "object") return null;
  const o = v as { cursor?: unknown; drafting?: unknown };
  const c = o.cursor as CursorWire | null | undefined;
  const cursor =
    c && typeof c === "object" && Number.isFinite(c.x) && Number.isFinite(c.y)
      ? { x: c.x, y: c.y }
      : null;
  const drafting = Array.isArray(o.drafting) ? o.drafting.filter(ID).slice(0, 50) : [];
  return { cursor, drafting };
}

const METRES = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 10_000;

/** The `view` part of an aware frame: a whole step 0–50 and a finite, positive viewport; else null. */
export function parseView(v: unknown): ViewWire | null {
  if (!v || typeof v !== "object") return null;
  const o = v as { step?: unknown; viewport?: unknown };
  const step = o.step;
  if (typeof step !== "number" || !Number.isInteger(step) || step < 0 || step > 50) return null;
  const vp = o.viewport as Record<string, unknown> | null | undefined;
  if (!vp || typeof vp !== "object") return null;
  const { x, y, w, h } = vp;
  if (!METRES(x) || !METRES(y) || !METRES(w) || !METRES(h) || w <= 0 || h <= 0) return null;
  return { step, viewport: { x, y, w, h } };
}
