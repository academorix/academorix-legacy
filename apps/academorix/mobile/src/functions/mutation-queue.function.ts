/**
 * Persistent mutation queue for offline attendance marks, RSVP responses, desk check-ins and
 * text messages (row 2.70).
 *
 * Queue entries carry their original Idempotency-Key, are persisted to AsyncStorage,
 * replay in order, and move server refusals to a conflict list.
 *
 * Design decisions (see brief 03):
 * - Storage: SQLite `kv` table (src/functions/queue-storage.function.ts; AsyncStorage on old binaries), key
 *   `academorix.mutation-queue.v1`, one JSON array
 * - Entry scope: entries are scoped by (tenantId, userId); only the current scope is visible
 * - Payload kinds: closed union (attendance.mark, rsvp.respond, desk.checkIn, test.record,
 *   message.send); ids + enums only, except a message, which carries the text its sender typed
 *   (their own words, kept on this device until sent and wiped at sign-out); each kind is a lane
 *   (`pending(kind)`, `conflicts(kind)`) — spec 054 D8
 * - Coalescing: same (eventId, athleteId) replaces older pending entry; desk check-ins, test
 *   results and messages never coalesce (the server dedupes on the Idempotency-Key)
 * - Replay: network errors retry; permanent errors become conflicts
 * - One flush at a time: concurrent calls share the same promise
 */

import { isApiError, newIdempotencyKey, type ApiErrorCode } from "@academorix/api";
import {
  isDeskStage,
  MAX_MESSAGE_LENGTH,
  type AttendanceStatus,
  type AttendanceMethod,
  type DeskStage,
  type Id,
  type RsvpStatus,
} from "@academorix/domain";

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
      /**
       * The invitation's version the screen showed when the answer was given. A replay after
       * someone else answered is refused (`aborted`) and lands in the conflict list.
       */
      expectedVersion?: number;
    }
  | {
      kind: "desk.checkIn";
      eventId: Id<"event">;
      athleteIds: Id<"athlete">[];
      stage: DeskStage;
      /** When the desk saw it (ISO); the server bounds it to 12 h past / 5 min future. */
      observedAt: string;
    }
  | {
      kind: "test.record";
      /** Append to an existing session; null starts one on the server. */
      sessionId: Id<"testSession"> | null;
      teamId: Id<"team">;
      /** Calendar date (YYYY-MM-DD) the tests were run. */
      testedOn: string;
      results: { athleteId: Id<"athlete">; testKey: string; value: number }[];
    }
  | {
      /** A text message typed while the connection was down (attachments need a connection). */
      kind: "message.send";
      threadId: Id<"thread">;
      body: string;
      /** Public user ids mentioned in the body (thread members only, max 20). */
      mentions: Id<"user">[];
    };

/** A lane is a payload kind. */
export type QueueLane = QueuePayload["kind"];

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
/** One desk check-in covers at most a session's roster. */
const MAX_DESK_ATHLETES = 100;
/** The server takes at most 500 results per call. */
const MAX_TEST_RESULTS = 500;
const TEST_KEY_PATTERN = /^[a-z0-9_]{1,40}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
/** The server's own bound on mentions per message. */
const MAX_MENTIONS = 20;

/**
 * Empties the queue for every scope on this device (sign-out, spec 054 11.6 / property 12). The
 * leave guard has already offered "Send now" or "Discard"; what is left can't be replayed by the
 * next person. Writes `[]` rather than deleting, so the AsyncStorage migration never refills it.
 */
export async function clearQueueStorage(storage: QueueStorage): Promise<void> {
  await storage.setItem(STORAGE_KEY, "[]");
}

/**
 * Gives each queue instance a view of `storage` that stops writing once `wipe()` has run, so a
 * flush still in flight at sign-out can't persist the wiped entries back.
 */
export function wipeableQueueStorage(storage: QueueStorage) {
  let generation = 0;
  return {
    open(): QueueStorage {
      const opened = generation;
      return {
        getItem: (key) => storage.getItem(key),
        setItem: async (key, value) => {
          if (opened === generation) await storage.setItem(key, value);
        },
      };
    },
    async wipe(): Promise<void> {
      generation += 1;
      await clearQueueStorage(storage);
    },
  };
}

/**
 * When the person made the change (ISO), sent with a replayed attendance mark: the entry's
 * enqueue time, never the send time. A newer mark for the same athlete replaces the entry (and
 * its time); `retry` keeps it, so retrying can't push an old mark over a newer correction.
 */
export function observedAtOf(entry: Pick<QueueEntry, "createdAt">): string {
  return new Date(entry.createdAt).toISOString();
}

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
    const version = p.expectedVersion;
    if (version !== undefined && (!Number.isInteger(version) || (version as number) < 0))
      return null;
    // Reject extra fields
    const allowed = ["kind", "eventId", "athleteId", "status", "note", "expectedVersion"];
    const keys = Object.keys(p);
    if (keys.some((k) => !allowed.includes(k))) return null;
    return {
      kind: "rsvp.respond",
      eventId: p.eventId,
      athleteId: p.athleteId,
      status: p.status,
      note: note as string | null,
      ...(version !== undefined ? { expectedVersion: version as number } : {}),
    };
  }

  if (kind === "desk.checkIn") {
    if (!isValidId(p.eventId)) return null;
    const ids = p.athleteIds;
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_DESK_ATHLETES) return null;
    if (!ids.every(isValidId)) return null;
    if (typeof p.stage !== "string" || !isDeskStage(p.stage)) return null;
    if (typeof p.observedAt !== "string" || Number.isNaN(Date.parse(p.observedAt))) return null;
    const allowed = ["kind", "eventId", "athleteIds", "stage", "observedAt"];
    if (Object.keys(p).some((k) => !allowed.includes(k))) return null;
    return {
      kind: "desk.checkIn",
      eventId: p.eventId,
      athleteIds: [...ids] as Id<"athlete">[],
      stage: p.stage,
      observedAt: p.observedAt,
    };
  }

  if (kind === "test.record") {
    if (p.sessionId !== null && !isValidId(p.sessionId)) return null;
    if (!isValidId(p.teamId)) return null;
    if (
      typeof p.testedOn !== "string" ||
      !ISO_DATE_PATTERN.test(p.testedOn) ||
      Number.isNaN(Date.parse(p.testedOn))
    )
      return null;
    const rows = p.results;
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > MAX_TEST_RESULTS) return null;
    const results: { athleteId: Id<"athlete">; testKey: string; value: number }[] = [];
    for (const r of rows) {
      if (typeof r !== "object" || r === null) return null;
      const row = r as Record<string, unknown>;
      if (!isValidId(row.athleteId)) return null;
      if (typeof row.testKey !== "string" || !TEST_KEY_PATTERN.test(row.testKey)) return null;
      if (typeof row.value !== "number" || !Number.isFinite(row.value)) return null;
      if (Object.keys(row).some((k) => k !== "athleteId" && k !== "testKey" && k !== "value"))
        return null;
      results.push({
        athleteId: row.athleteId as Id<"athlete">,
        testKey: row.testKey,
        value: row.value,
      });
    }
    const allowed = ["kind", "sessionId", "teamId", "testedOn", "results"];
    if (Object.keys(p).some((k) => !allowed.includes(k))) return null;
    return {
      kind: "test.record",
      sessionId: p.sessionId as Id<"testSession"> | null,
      teamId: p.teamId as Id<"team">,
      testedOn: p.testedOn,
      results,
    };
  }

  if (kind === "message.send") {
    if (!isValidId(p.threadId)) return null;
    if (typeof p.body !== "string") return null;
    const body = p.body.trim();
    if (!body || body.length > MAX_MESSAGE_LENGTH) return null;
    const mentions = p.mentions;
    if (!Array.isArray(mentions) || mentions.length > MAX_MENTIONS) return null;
    if (!mentions.every(isValidId)) return null;
    const allowed = ["kind", "threadId", "body", "mentions"];
    if (Object.keys(p).some((k) => !allowed.includes(k))) return null;
    return {
      kind: "message.send",
      threadId: p.threadId as Id<"thread">,
      body,
      mentions: [...mentions] as Id<"user">[],
    };
  }

  return null;
}

/** The coalescing key of a payload; null when it never coalesces. */
function coalesceKeyOf(payload: QueuePayload): string | null {
  return payload.kind === "desk.checkIn" ||
    payload.kind === "test.record" ||
    payload.kind === "message.send"
    ? null
    : `${payload.kind}:${payload.eventId}:${payload.athleteId}`;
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
  /** Pending entries only, optionally of one lane. */
  pending(lane?: QueueLane): QueueEntry[];
  /** Conflict entries only, optionally of one lane. */
  conflicts(lane?: QueueLane): QueueEntry[];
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
        "Invalid payload: must be attendance.mark, rsvp.respond, desk.checkIn, test.record or message.send with valid ids, enums, note ≤ 280 chars and a message within the length limit",
      );
    }

    await load();
    const nowTs = now();

    // Coalesce: remove older pending entry for the same (eventId, athleteId, kind)
    const coalesceKey = coalesceKeyOf(valid);
    if (coalesceKey) {
      entries_ = entries_.filter(
        (e) => !inScope(e) || e.state !== "pending" || coalesceKeyOf(e.payload) !== coalesceKey,
      );
    }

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

  const inLane = (e: QueueEntry, lane?: QueueLane) => !lane || e.payload.kind === lane;

  const pending = (lane?: QueueLane) =>
    entries().filter((e) => e.state === "pending" && inLane(e, lane));

  const conflicts = (lane?: QueueLane) =>
    entries().filter((e) => e.state === "conflict" && inLane(e, lane));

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
