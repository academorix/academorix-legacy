import type { ParticipantWire } from "./protocol";

/*
 * The pure rules of spec 047, shared by the services and the clients so both sides agree and
 * each rule is tested once. Every clock is injected.
 */

/** Heartbeat interval (criterion 7.1) and the Participant time-to-live (1.5, 3.3). */
export const HEARTBEAT_MS = 10_000;
export const PARTICIPANT_TTL_MS = 30_000;

/** Reconnect delay before attempt `n` (0-based): 1 s, 2 s, 4 s … capped at 30 s (1.7). */
export function backoffDelay(attempt: number): number {
  const n = Math.max(0, Math.floor(attempt));
  return Math.min(30_000, 1_000 * 2 ** Math.min(n, 15));
}

// --- coalescing (3.6) ---------------------------------------------------------------------

export const STATE_BURST_PER_SECOND = 10;
/** Beyond this many state changes in one second the connection gets `rate_limited`. */
export const STATE_ABUSE_PER_SECOND = 100;

export type CoalesceDecision<S> =
  | { action: "send"; state: S }
  | { action: "defer"; flushAt: number }
  | { action: "reject" };

/**
 * Per-(connection, room) state coalescer: up to 10 changes in a one-second window go straight
 * through; after that only the latest is kept and flushed once at the end of the window
 * (`flush`). More than 100 in a window is rejected (`rate_limited`).
 */
export class StateCoalescer<S> {
  private windowStart = -Infinity;
  private count = 0;
  private pending: { state: S } | null = null;

  offer(state: S, now: number): CoalesceDecision<S> {
    if (now - this.windowStart >= 1_000) {
      this.windowStart = now;
      this.count = 0;
    }
    this.count++;
    if (this.count > STATE_ABUSE_PER_SECOND) return { action: "reject" };
    if (this.count <= STATE_BURST_PER_SECOND && !this.pending) return { action: "send", state };
    this.pending = { state };
    return { action: "defer", flushAt: this.windowStart + 1_000 };
  }

  /** The deferred latest state, once its window has passed (else null). */
  flush(now: number): S | null {
    if (!this.pending || now < this.windowStart + 1_000) return null;
    const s = this.pending.state;
    this.pending = null;
    this.windowStart = now;
    this.count = 1;
    return s;
  }
}

/** A fixed-window counter for frames per second (Yjs updates, awareness). */
export class WindowLimiter {
  private windowStart = -Infinity;
  private count = 0;
  constructor(
    private readonly max: number,
    private readonly windowMs = 1_000,
  ) {}

  /** True when the frame is within the limit. */
  take(now: number): boolean {
    if (now - this.windowStart >= this.windowMs) {
      this.windowStart = now;
      this.count = 0;
    }
    this.count++;
    return this.count <= this.max;
  }
}

// --- ordering and dedupe (3.2, Property 4) --------------------------------------------------

/**
 * Per-room delivery gate: an event passes only when its `seq` is above the last one delivered
 * for that room, so an at-least-once redelivery or a stale fan-out copy is dropped. A snapshot
 * resets the room to its `seq`.
 */
export class SeqGate {
  private last = new Map<string, number>();

  pass(room: string, seq: number): boolean {
    const prev = this.last.get(room) ?? 0;
    if (seq <= prev) return false;
    this.last.set(room, seq);
    return true;
  }

  reset(room: string, seq: number): void {
    this.last.set(room, seq);
  }

  forget(room: string): void {
    this.last.delete(room);
  }
}

// --- large rooms (7.2, Property 9) ----------------------------------------------------------

export const LARGE_ROOM = 50;
export const LARGE_ROOM_SHOWN = 5;

export function truncateParticipants(all: readonly ParticipantWire[]): {
  participants: ParticipantWire[];
  truncated: boolean;
  total: number;
} {
  const total = all.length;
  if (total <= LARGE_ROOM) return { participants: [...all], truncated: false, total };
  return { participants: all.slice(0, LARGE_ROOM_SHOWN), truncated: true, total };
}

// --- presentation helpers -------------------------------------------------------------------

export const PALETTE_SIZE = 8;

/** A stable colour index for a user (the same in every Room and on every client). */
export function colourFor(userId: string): number {
  let h = 2166136261;
  for (let i = 0; i < userId.length; i++) {
    h ^= userId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % PALETTE_SIZE;
}

/** Analytics bucket for a participant count (6.3: enum only). */
export type ParticipantsBucket = "1" | "2" | "3-5" | "6-10" | "11+";
export function participantsBucket(n: number): ParticipantsBucket {
  if (n <= 1) return "1";
  if (n === 2) return "2";
  if (n <= 5) return "3-5";
  if (n <= 10) return "6-10";
  return "11+";
}

/** Live-region rate limit (6.1, Property 10): at most one announcement per room per 10 s. */
export const ANNOUNCE_INTERVAL_MS = 10_000;

export class Announcer {
  private lastAt = new Map<string, number>();

  /** True when an announcement for `room` may be made now (and records it). */
  allow(room: string, now: number): boolean {
    const prev = this.lastAt.get(room);
    if (prev !== undefined && now - prev < ANNOUNCE_INTERVAL_MS) return false;
    this.lastAt.set(room, now);
    return true;
  }
}

// --- document limits ------------------------------------------------------------------------

/** One Yjs update frame (base64-decoded bytes). */
export const MAX_UPDATE_BYTES = 64 * 1024;
/** A whole document's encoded state. */
export const MAX_DOC_BYTES = 512 * 1024;
/** Yjs update frames per connection per second. */
export const MAX_UPDATES_PER_SECOND = 60;
/** Awareness (cursor) frames per connection per second; the client throttles to ~20. */
export const MAX_AWARENESS_PER_SECOND = 30;
