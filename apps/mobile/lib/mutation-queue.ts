/**
 * Persistent mutation queue for offline attendance marks and RSVP responses.
 *
 * Queue entries carry their original Idempotency-Key, are persisted to AsyncStorage,
 * replay in order, and move server refusals to a conflict list.
 *
 * Design decisions (see brief 03):
 * - Storage: AsyncStorage, key `academorix.mutation-queue.v1`, one JSON array
 * - Entry scope: entries are scoped by (tenantId, userId); only the current scope is visible
 * - Payload kinds: closed union (attendance.mark, rsvp.respond), ids + enums only
 * - Coalescing: same (eventId, athleteId) replaces older pending entry
 * - Replay: network errors retry; permanent errors become conflicts
 * - One flush at a time: concurrent calls share the same promise
 */

import { isApiError, newIdempotencyKey, type ApiErrorCode } from "@academorix/api";
import type { AttendanceStatus, AttendanceMethod, Id, RsvpStatus } from "@academorix/domain";

// ——— Types —————————————————————————————————————————————————————————————————————

/** The closed union of payload kinds the queue accepts. */
export type QueuePayload =
  | {
      kind: "attendance.mark";
      eventId: Id<"event">;
      athleteId: Id<"athlete">;
      status: AttendanceStatus;
      method: AttendanceMethod;
      note: string | null;
    }
  | {
      kind: "rsvp.respond";
      eventId: Id<"event">;
      athleteId: Id<"athlete">;
      status: RsvpStatus;
      note: string | null;
    };

/** Saved state of a mutation. */
export interface QueueEntry {
  /** The idempotency key, created once at enqueue and reused on every retry. */
  key: string;
  tenantId: string;
  userId: string;
  createdAt: number;
  /** Retry count, incremented on transient errors. */
  attempts: number;
  state: "pending" | "conflict";
  conflict?: { code: ApiErrorCode; message: string };
  payload: QueuePayload;
}

/** Storage interface (AsyncStorage in production, in-memory for tests). */
export interface QueueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

/** Sends a queued entry to the server. */
export type QueueSender = (entry: QueueEntry) => Promise<void>;

const STORAGE_KEY = "academorix.mutation-queue.v1";
const ID_PATTERN = /^[a-z]{2,6}_[A-Za-z0-9]{6,40}$/;
const MAX_NOTE_LENGTH = 280;

/** Exponential backoff with a cap: min(2000 * 2^attempts, 60000). */
export function nextDelayMs(attempts: number): number {
  return Math.min(2000 * Math.pow(2, attempts), 60000);
}

// ——— Validation —————————————————————————————————————————————————————————————————

function isValidId(id: unknown): id is string {
  return typeof id === "string" && ID_PATTERN.test(id);
}

function isValidStatus<K extends "attendance.mark" | "rsvp.respond">(
  kind: K,
  status: unknown,
): status is K extends "attendance.mark"
  ? AttendanceStatus
  : K extends "rsvp.respond"
    ? RsvpStatus
    : never {
  if (kind === "attendance.mark") {
    return status === "present" || status === "absent" || status === "late" || status === "excused";
  }
  if (kind === "rsvp.respond") {
    return (
      status === "pending" ||
      status === "confirmed" ||
      status === "declined" ||
      status === "cancelled"
    );
  }
  return false;
}

function isValidMethod(method: unknown): method is AttendanceMethod {
  return method === "manual" || method === "qr" || method === "nfc" || method === "self";
}

function validatePayload(payload: unknown): QueuePayload | null {
  if (typeof payload !== "object" || payload === null) return null;

  const p = payload as Record<string, unknown>;
  const kind = p.kind;

  if (kind === "attendance.mark") {
    if (!isValidId(p.eventId)) return null;
    if (!isValidId(p.athleteId)) return null;
    if (!isValidStatus("attendance.mark", p.status)) return null;
    if (!isValidMethod(p.method)) return null;
    const note = p.note;
    if (note !== null && typeof note !== "string") return null;
    if (typeof note === "string" && note.length > MAX_NOTE_LENGTH) return null;
    // Reject extra fields (e.g., names)
    const allowed = ["kind", "eventId", "athleteId", "status", "method", "note"];
    const keys = Object.keys(p);
    if (keys.some((k) => !allowed.includes(k))) return null;
    return {
      kind: "attendance.mark",
      eventId: p.eventId,
      athleteId: p.athleteId,
      status: p.status,
      method: p.method,
      note: note as string | null,
    };
  }

  if (kind === "rsvp.respond") {
    if (!isValidId(p.eventId)) return null;
    if (!isValidId(p.athleteId)) return null;
    if (!isValidStatus("rsvp.respond", p.status)) return null;
    const note = p.note;
    if (note !== null && typeof note !== "string") return null;
    if (typeof note === "string" && note.length > MAX_NOTE_LENGTH) return null;
    // Reject extra fields
    const allowed = ["kind", "eventId", "athleteId", "status", "note"];
    const keys = Object.keys(p);
    if (keys.some((k) => !allowed.includes(k))) return null;
    return {
      kind: "rsvp.respond",
      eventId: p.eventId,
      athleteId: p.athleteId,
      status: p.status,
      note: note as string | null,
    };
  }

  return null;
}

function validateEntry(entry: unknown): QueueEntry | null {
  if (typeof entry !== "object" || entry === null) return null;

  const e = entry as Record<string, unknown>;

  if (typeof e.key !== "string" || !e.key) return null;
  if (typeof e.tenantId !== "string" || !e.tenantId) return null;
  if (typeof e.userId !== "string" || !e.userId) return null;
  if (typeof e.createdAt !== "number") return null;
  if (typeof e.attempts !== "number") return null;
  if (e.state !== "pending" && e.state !== "conflict") return null;
  if (e.state === "conflict") {
    const c = e.conflict;
    if (typeof c !== "object" || c === null) return null;
    const cc = c as Record<string, unknown>;
    if (typeof cc.code !== "string") return null;
    if (typeof cc.message !== "string") return null;
  }

  const payload = validatePayload(e.payload);
  if (!payload) return null;

  return {
    key: e.key,
    tenantId: e.tenantId,
    userId: e.userId,
    createdAt: e.createdAt,
    attempts: e.attempts,
    state: e.state,
    conflict: e.conflict as { code: ApiErrorCode; message: string } | undefined,
    payload,
  };
}

// ——— Queue Implementation ——————————————————————————————————————————————————————

export interface MutationQueue {
  /** Load entries from storage. Called once at startup. */
  load(): Promise<void>;
  /** Add a new payload to the queue. Throws on invalid payload. */
  enqueue(payload: QueuePayload): Promise<void>;
  /** All entries for the current scope (pending + conflict). */
  entries(): QueueEntry[];
  /** Pending entries only. */
  pending(): QueueEntry[];
  /** Conflict entries only. */
  conflicts(): QueueEntry[];
  /** Remove an entry permanently. */
  discard(key: string): Promise<void>;
  /** Retry a conflict (turns it back into pending). */
  retry(key: string): Promise<void>;
  /** Flush pending entries while online. Returns counts. */
  flush(): Promise<{ sent: number; conflicts: number; remaining: number }>;
  /** Subscribe to changes. */
  subscribe(listener: () => void): () => void;
}

export function createMutationQueue(options: {
  storage: QueueStorage;
  scope: { tenantId: string; userId: string };
  send: QueueSender;
  isOnline: () => boolean;
  now?: () => number;
}): MutationQueue {
  const { storage, scope, send, isOnline, now = Date.now } = options;

  let entries_: QueueEntry[] = [];
  const listeners = new Set<() => void>();
  let flushPromise_: Promise<{ sent: number; conflicts: number; remaining: number }> | null = null;
  let loaded_ = false;

  const notify = () => {
    for (const l of listeners) l();
  };

  const persist = async () => {
    await storage.setItem(STORAGE_KEY, JSON.stringify(entries_));
  };

  const inScope = (e: QueueEntry) => e.tenantId === scope.tenantId && e.userId === scope.userId;

  const load = async (): Promise<void> => {
    if (loaded_) return;
    loaded_ = true;
    try {
      const raw = await storage.getItem(STORAGE_KEY);
      if (!raw) {
        entries_ = [];
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        entries_ = [];
        return;
      }
      if (!Array.isArray(parsed)) {
        entries_ = [];
        return;
      }
      // Validate each entry, dropping malformed ones (never throw)
      entries_ = parsed.map(validateEntry).filter((e): e is QueueEntry => e !== null);
    } catch {
      // Storage errors are tolerated (never throw)
      entries_ = [];
    }
  };

  const enqueue = async (payload: QueuePayload): Promise<void> => {
    const valid = validatePayload(payload);
    if (!valid) {
      throw new Error(
        "Invalid payload: must be attendance.mark or rsvp.respond with valid ids, enums, and note ≤ 280 chars",
      );
    }

    await load();
    const nowTs = now();

    // Coalesce: remove older pending entry for the same (eventId, athleteId, kind)
    const coalesceKey = `${payload.kind}:${payload.eventId}:${payload.athleteId}`;
    entries_ = entries_.filter((e) => {
      if (!inScope(e) || e.state !== "pending") return true;
      const ek = `${e.payload.kind}:${e.payload.eventId}:${e.payload.athleteId}`;
      return ek !== coalesceKey;
    });

    const entry: QueueEntry = {
      key: newIdempotencyKey(),
      tenantId: scope.tenantId,
      userId: scope.userId,
      createdAt: nowTs,
      attempts: 0,
      state: "pending",
      payload: valid,
    };

    entries_.push(entry);
    await persist();
    notify();
  };

  const entries = () => entries_.filter(inScope);

  const pending = () => entries().filter((e) => e.state === "pending");

  const conflicts = () => entries().filter((e) => e.state === "conflict");

  const discard = async (key: string): Promise<void> => {
    await load();
    const before = entries_.length;
    entries_ = entries_.filter((e) => e.key !== key);
    if (entries_.length !== before) {
      await persist();
      notify();
    }
  };

  const retry = async (key: string): Promise<void> => {
    await load();
    let changed = false;
    for (const e of entries_) {
      if (e.key === key && e.state === "conflict") {
        e.state = "pending";
        e.conflict = undefined;
        e.attempts = 0;
        changed = true;
      }
    }
    if (changed) {
      await persist();
      notify();
    }
  };

  const flush = async (): Promise<{ sent: number; conflicts: number; remaining: number }> => {
    // Offline: send nothing
    if (!isOnline()) {
      return { sent: 0, conflicts: 0, remaining: pending().length };
    }

    // One flush at a time
    if (flushPromise_) return flushPromise_;

    flushPromise_ = (async () => {
      await load();
      let sentCount = 0;
      let conflictsCount = 0;

      const toSend = entries_.filter((e) => inScope(e) && e.state === "pending");

      for (const entry of toSend) {
        try {
          await send(entry);
          // Success: remove the entry
          entries_ = entries_.filter((e) => e.key !== entry.key);
          sentCount += 1;
        } catch (err) {
          if (!isApiError(err)) {
            // Unknown error: stop, keep pending, increment attempts
            entry.attempts += 1;
            await persist();
            notify();
            return { sent: sentCount, conflicts: conflictsCount, remaining: pending().length };
          }

          // Classify the error
          switch (err.code) {
            case "unauthenticated":
              // Stop the flush, keep every entry (paused until sign-in)
              await persist();
              notify();
              return { sent: sentCount, conflicts: conflictsCount, remaining: pending().length };

            case "unavailable":
            case "resource_exhausted":
              // Network-like error: stop, keep pending, increment attempts
              entry.attempts += 1;
              await persist();
              notify();
              return { sent: sentCount, conflicts: conflictsCount, remaining: pending().length };

            case "failed_precondition":
            case "permission_denied":
            case "not_found":
            case "invalid_argument":
            case "aborted":
              // Permanent error: mark conflict, persist, keep going
              entry.state = "conflict";
              entry.conflict = { code: err.code, message: err.message };
              conflictsCount += 1;
              // No persist here - will batch below
              break;

            default: {
              // Exhaustive check
              const _exhaustive: never = err.code;
              return _exhaustive;
            }
          }
        }
      }

      // Persist all changes (successful sends + conflicts) once at the end
      if (sentCount > 0 || conflictsCount > 0) {
        await persist();
        notify();
      }
      return { sent: sentCount, conflicts: conflictsCount, remaining: pending().length };
    })();

    const result = await flushPromise_;
    flushPromise_ = null;
    return result;
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    load,
    enqueue,
    entries,
    pending,
    conflicts,
    discard,
    retry,
    flush,
    subscribe,
  };
}
