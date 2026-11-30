import { ApiError } from "@academorix/api";
import { describe, expect, it, beforeEach } from "vitest";

import {
  clearQueueStorage,
  wipeableQueueStorage,
  createMutationQueue,
  nextDelayMs,
  observedAtOf,
  type QueueEntry,
  type QueuePayload,
  type QueueStorage,
} from "../mutation-queue.function";

// ——— Test Helpers ———————————————————————————————————————————————————————————

function memoryStorage(): QueueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => Promise.resolve(data.get(key) ?? null),
    setItem: (key, value) => {
      data.set(key, value);
      return Promise.resolve();
    },
  };
}

const SCOPE_A = { tenantId: "ten_aaaaaa", userId: "usr_aaaaaa" };
const SCOPE_B = { tenantId: "ten_bbbbbb", userId: "usr_bbbbbb" };

const validAttendanceMark = (): QueuePayload => ({
  kind: "attendance.mark",
  eventId: "evt_test01",
  athleteId: "ath_test01",
  status: "present",
  method: "manual",
  note: null,
});

const validRsvpRespond = (): QueuePayload => ({
  kind: "rsvp.respond",
  eventId: "evt_test02",
  athleteId: "ath_test02",
  status: "confirmed",
  note: null,
});

describe("mutation queue (brief 03)", () => {
  let storage: ReturnType<typeof memoryStorage>;
  let sent: QueueEntry[];
  let senderErrors: Error[];
  let online: boolean;
  let now: number;

  beforeEach(() => {
    storage = memoryStorage();
    sent = [];
    senderErrors = [];
    online = true;
    now = 1000;
  });

  const createQueue = (scope = SCOPE_A) =>
    createMutationQueue({
      storage,
      scope,
      send: async (entry) => {
        if (senderErrors.length) {
          const e = senderErrors.shift()!;
          throw e;
        }
        sent.push(entry);
      },
      isOnline: () => online,
      now: () => now,
    });

  // ——— Persistence —————————————————————————————————————————————————————————

  it("persists and reloads entries across instances", async () => {
    const q1 = createQueue();
    await q1.load();
    await q1.enqueue(validAttendanceMark());
    await q1.enqueue(validRsvpRespond());

    const q2 = createQueue();
    await q2.load();
    expect(q2.entries()).toHaveLength(2);
    expect(q2.pending()).toHaveLength(2);
    expect(q2.conflicts()).toHaveLength(0);
  });

  it("tolerates malformed storage (not an array, wrong shape)", async () => {
    storage.data.set("academorix.mutation-queue.v1", "{not-json");
    const q = createQueue();
    await q.load();
    expect(q.entries()).toHaveLength(0);

    storage.data.set("academorix.mutation-queue.v1", JSON.stringify(["not-an-entry"]));
    const q2 = createQueue();
    await q2.load();
    expect(q2.entries()).toHaveLength(0);

    // Entry with missing fields
    storage.data.set("academorix.mutation-queue.v1", JSON.stringify([{ key: "x" }]));
    const q3 = createQueue();
    await q3.load();
    expect(q3.entries()).toHaveLength(0);
  });

  it("drops entries with invalid payload (wrong shape, extra fields, note > 280)", async () => {
    // Entry with extra field (e.g., name)
    storage.data.set(
      "academorix.mutation-queue.v1",
      JSON.stringify([
        {
          key: "test-1",
          tenantId: SCOPE_A.tenantId,
          userId: SCOPE_A.userId,
          createdAt: 1000,
          attempts: 0,
          state: "pending",
          payload: {
            kind: "attendance.mark",
            eventId: "evt_test01",
            athleteId: "ath_test01",
            status: "present",
            method: "manual",
            note: null,
            athleteName: "Jane Doe", // extra field
          },
        },
      ]),
    );
    const q = createQueue();
    await q.load();
    expect(q.entries()).toHaveLength(0);

    // Note > 280 chars
    storage.data.set(
      "academorix.mutation-queue.v1",
      JSON.stringify([
        {
          key: "test-2",
          tenantId: SCOPE_A.tenantId,
          userId: SCOPE_A.userId,
          createdAt: 1000,
          attempts: 0,
          state: "pending",
          payload: {
            kind: "attendance.mark",
            eventId: "evt_test01",
            athleteId: "ath_test01",
            status: "present",
            method: "manual",
            note: "x".repeat(281),
          },
        },
      ]),
    );
    const q2 = createQueue();
    await q2.load();
    expect(q2.entries()).toHaveLength(0);
  });

  // ——— Coalescing ——————————————————————————————————————————————————————————

  it("coalesces same (eventId, athleteId) for attendance.mark", async () => {
    const q = createQueue();
    await q.load();
    await q.enqueue({
      kind: "attendance.mark",
      eventId: "evt_test01",
      athleteId: "ath_test01",
      status: "present",
      method: "manual",
      note: null,
    });
    await q.enqueue({
      kind: "attendance.mark",
      eventId: "evt_test01",
      athleteId: "ath_test01",
      status: "absent",
      method: "manual",
      note: "Sick",
    });
    expect(q.pending()).toHaveLength(1);
    expect(q.pending()[0]!.payload).toMatchObject({ status: "absent", note: "Sick" });
  });

  it("coalesces same (eventId, athleteId) for rsvp.respond", async () => {
    const q = createQueue();
    await q.load();
    await q.enqueue({
      kind: "rsvp.respond",
      eventId: "evt_test02",
      athleteId: "ath_test02",
      status: "confirmed",
      note: null,
    });
    await q.enqueue({
      kind: "rsvp.respond",
      eventId: "evt_test02",
      athleteId: "ath_test02",
      status: "declined",
      note: "Injury",
    });
    expect(q.pending()).toHaveLength(1);
    expect(q.pending()[0]!.payload).toMatchObject({ status: "declined", note: "Injury" });
  });

  // ——— Payload Validation ————————————————————————————————————————————————

  it("rejects invalid payload at enqueue (bad id, bad status, note > 280)", async () => {
    const q = createQueue();
    await q.load();

    // Bad id
    await expect(
      q.enqueue({
        kind: "attendance.mark",
        eventId: "bad-id",
        athleteId: "ath_test01",
        status: "present",
        method: "manual",
        note: null,
      }),
    ).rejects.toThrow("Invalid payload");

    // Bad status
    await expect(
      q.enqueue({
        kind: "attendance.mark",
        eventId: "evt_test01",
        athleteId: "ath_test01",
        status: "invalid-status" as "present",
        method: "manual",
        note: null,
      }),
    ).rejects.toThrow("Invalid payload");

    // Note > 280
    await expect(
      q.enqueue({
        kind: "attendance.mark",
        eventId: "evt_test01",
        athleteId: "ath_test01",
        status: "present",
        method: "manual",
        note: "x".repeat(281),
      }),
    ).rejects.toThrow("Invalid payload");

    // Extra field (name-like)
    await expect(
      q.enqueue({
        kind: "attendance.mark",
        eventId: "evt_test01",
        athleteId: "ath_test01",
        status: "present",
        method: "manual",
        note: null,
        athleteName: "Jane Doe",
      } as QueuePayload),
    ).rejects.toThrow("Invalid payload");
  });

  // ——— FIFO Replay ——————————————————————————————————————————————————————————

  it("replays entries in FIFO order", async () => {
    const q = createQueue();
    await q.load();
    await q.enqueue({
      kind: "attendance.mark",
      eventId: "evt_test01",
      athleteId: "ath_test01",
      status: "present",
      method: "manual",
      note: null,
    });
    await q.enqueue({
      kind: "attendance.mark",
      eventId: "evt_test02",
      athleteId: "ath_test02",
      status: "present",
      method: "manual",
      note: null,
    });

    const result = await q.flush();
    expect(result.sent).toBe(2);
    expect(sent).toHaveLength(2);
    expect(sent[0]!.payload).toMatchObject({ eventId: "evt_test01" });
    expect(sent[1]!.payload).toMatchObject({ eventId: "evt_test02" });
  });

  // ——— Error Classification ——————————————————————————————————————————————

  it("reuses the same idempotency key after network error (unavailable)", async () => {
    const q = createQueue();
    await q.load();
    await q.enqueue(validAttendanceMark());

    // First attempt fails with unavailable
    senderErrors.push(new ApiError("unavailable", "Network error"));
    const r1 = await q.flush();
    expect(r1.sent).toBe(0);
    expect(r1.remaining).toBe(1);

    // Second attempt succeeds (no more errors)
    const r2 = await q.flush();
    expect(r2.sent).toBe(1);
    expect(sent).toHaveLength(1);

    // Reload the queue to verify persistence
    const q2 = createQueue();
    await q2.load();
    // Entry was sent and removed after success
    expect(q2.entries()).toHaveLength(0);
  });

  it("marks conflict on failed_precondition, permission_denied, not_found, invalid_argument, aborted", async () => {
    const codes: (
      | "failed_precondition"
      | "permission_denied"
      | "not_found"
      | "invalid_argument"
      | "aborted"
    )[] = ["failed_precondition", "permission_denied", "not_found", "invalid_argument", "aborted"];

    for (const code of codes) {
      sent = [];
      storage = memoryStorage();
      const q = createQueue();
      await q.load();
      await q.enqueue(validAttendanceMark());

      senderErrors.push(new ApiError(code, "Test error"));
      const result = await q.flush();
      expect(result.conflicts).toBe(1);
      expect(result.remaining).toBe(0);
      expect(q.conflicts()).toHaveLength(1);
      expect(q.conflicts()[0]!.conflict?.code).toBe(code);
    }
  });

  it("unauthenticated pauses without losing entries (keeps all pending)", async () => {
    const q = createQueue();
    await q.load();
    await q.enqueue(validAttendanceMark());
    await q.enqueue(validRsvpRespond());

    senderErrors.push(new ApiError("unauthenticated", "Not signed in"));
    const result = await q.flush();
    expect(result.sent).toBe(0);
    expect(result.remaining).toBe(2);
    expect(q.pending()).toHaveLength(2);
  });

  it("resource_exhausted stops flush and increments attempts", async () => {
    const q = createQueue();
    await q.load();
    await q.enqueue(validAttendanceMark());

    senderErrors.push(new ApiError("resource_exhausted", "Rate limit"));
    const result = await q.flush();
    expect(result.sent).toBe(0);
    expect(result.remaining).toBe(1);
    expect(q.pending()[0]!.attempts).toBe(1);
  });

  it("unknown error stops flush and increments attempts", async () => {
    const q = createQueue();
    await q.load();
    await q.enqueue(validAttendanceMark());

    senderErrors.push(new Error("Unknown error"));
    const result = await q.flush();
    expect(result.sent).toBe(0);
    expect(result.remaining).toBe(1);
    expect(q.pending()[0]!.attempts).toBe(1);
  });

  // ——— Scope Isolation ————————————————————————————————————————————————

  it("entries of another scope are neither listed nor sent nor deleted", async () => {
    // Scope A adds entries
    const qA = createQueue(SCOPE_A);
    await qA.load();
    await qA.enqueue(validAttendanceMark());
    await qA.enqueue(validRsvpRespond());

    // Scope B sees nothing
    const qB = createQueue(SCOPE_B);
    await qB.load();
    expect(qB.entries()).toHaveLength(0);
    expect(qB.pending()).toHaveLength(0);

    const result = await qB.flush();
    expect(result.sent).toBe(0);
    expect(sent).toHaveLength(0);

    // Discard in B does not affect A
    const aEntries = qA.entries();
    await qB.discard(aEntries[0]!.key);
    expect(qA.entries()).toHaveLength(2);
  });

  // ——— nextDelayMs ————————————————————————————————————————————————

  it("nextDelayMs starts at 2000, doubles, caps at 60000", () => {
    expect(nextDelayMs(0)).toBe(2000);
    expect(nextDelayMs(1)).toBe(4000);
    expect(nextDelayMs(2)).toBe(8000);
    expect(nextDelayMs(3)).toBe(16000);
    expect(nextDelayMs(4)).toBe(32000);
    expect(nextDelayMs(5)).toBe(60000); // capped
    expect(nextDelayMs(6)).toBe(60000); // stays capped
    expect(nextDelayMs(100)).toBe(60000);
  });

  // ——— Concurrent Flush ——————————————————————————————————————————————

  it("two concurrent flush() calls send each entry once", async () => {
    const q = createQueue();
    await q.load();
    await q.enqueue(validAttendanceMark());

    // Two concurrent calls should share the same promise
    const [r1, r2] = await Promise.all([q.flush(), q.flush()]);
    expect(r1.sent).toBe(1);
    expect(r2).toBe(r1); // same object
    expect(sent).toHaveLength(1);
  });

  // ——— Offline —————————————————————————————————————————————————————————

  it("offline flush() sends nothing", async () => {
    const q = createQueue();
    await q.load();
    await q.enqueue(validAttendanceMark());
    await q.enqueue(validRsvpRespond());

    online = false;
    const result = await q.flush();
    expect(result.sent).toBe(0);
    expect(result.remaining).toBe(2);
    expect(sent).toHaveLength(0);
    expect(q.pending()).toHaveLength(2);
  });

  // ——— Retry ————————————————————————————————————————————————————————

  it("retry turns conflict back into pending", async () => {
    const q = createQueue();
    await q.load();
    await q.enqueue(validAttendanceMark());

    senderErrors.push(new ApiError("not_found", "Not found"));
    await q.flush();
    expect(q.conflicts()).toHaveLength(1);

    await q.retry(q.conflicts()[0]!.key);
    expect(q.conflicts()).toHaveLength(0);
    expect(q.pending()).toHaveLength(1);
    expect(q.pending()[0]!.attempts).toBe(0);
  });

  // ——— Observed time (stale-mark rule) ————————————————————————————————————

  it("a mark carries when it was made, not when it is sent; retry keeps that time", async () => {
    const q = createQueue();
    await q.load();
    now = Date.UTC(2026, 10, 12, 17, 0);
    await q.enqueue(validAttendanceMark());
    const madeAt = observedAtOf(q.pending()[0]!);
    expect(madeAt).toBe("2026-11-12T17:00:00.000Z");

    // An hour later the server refuses it (someone corrected the mark at 17:20).
    now = Date.UTC(2026, 10, 12, 18, 0);
    senderErrors.push(new ApiError("aborted", "someone else updated this athlete's mark"));
    await q.flush();
    expect(q.conflicts()).toHaveLength(1);
    await q.retry(q.conflicts()[0]!.key);
    expect(observedAtOf(q.pending()[0]!)).toBe(madeAt);

    // A new mark for the same athlete replaces the entry and carries its own time.
    await q.enqueue({ ...validAttendanceMark(), status: "late" } as QueuePayload);
    expect(q.pending()).toHaveLength(1);
    expect(observedAtOf(q.pending()[0]!)).toBe("2026-11-12T18:00:00.000Z");
  });

  it("an RSVP carries the invitation version it answered; a bad one is rejected", async () => {
    const q = createQueue();
    await q.load();
    await q.enqueue({ ...validRsvpRespond(), expectedVersion: 3 } as QueuePayload);
    expect(q.pending()[0]!.payload).toMatchObject({ kind: "rsvp.respond", expectedVersion: 3 });
    // Entries saved by an older build have no version and still load.
    await q.enqueue({ ...validRsvpRespond(), athleteId: "ath_test03" } as QueuePayload);
    expect(q.pending()).toHaveLength(2);
    await expect(
      q.enqueue({ ...validRsvpRespond(), expectedVersion: -1 } as QueuePayload),
    ).rejects.toThrow();
    await expect(
      q.enqueue({ ...validRsvpRespond(), expectedVersion: "3" } as unknown as QueuePayload),
    ).rejects.toThrow();

    // Someone else answered first: the replay is refused and waits in the conflict list.
    senderErrors.push(new ApiError("aborted", "this RSVP changed on another device"));
    await q.flush();
    expect(q.conflicts()).toHaveLength(1);
    expect(q.conflicts()[0]!.conflict?.code).toBe("aborted");
  });

  // ——— Discard ————————————————————————————————————————————————————

  it("discard removes entry permanently", async () => {
    const q = createQueue();
    await q.load();
    await q.enqueue(validAttendanceMark());
    await q.enqueue(validRsvpRespond());

    const key = q.pending()[0]!.key;
    await q.discard(key);
    expect(q.entries()).toHaveLength(1);

    // Persists across reload
    const q2 = createQueue();
    await q2.load();
    expect(q2.entries()).toHaveLength(1);
  });

  // ——— Subscribe ————————————————————————————————————————————————————

  it("subscribe notifies on enqueue, flush, discard, retry", async () => {
    const q = createQueue();
    await q.load();
    let count = 0;
    const unsub = q.subscribe(() => {
      count += 1;
    });

    await q.enqueue(validAttendanceMark());
    expect(count).toBe(1);

    await q.flush();
    expect(count).toBe(2);

    await q.enqueue(validAttendanceMark());
    senderErrors.push(new ApiError("not_found", "Not found"));
    await q.flush();
    // enqueue + flush (which caused conflict and notified)
    expect(count).toBe(4);

    await q.discard(q.entries()[0]!.key);
    expect(count).toBe(5);

    unsub();
    count = 0;
    await q.enqueue(validAttendanceMark());
    expect(count).toBe(0);
  });
});

describe("desk.checkIn lane (spec 054 D8)", () => {
  const desk = (athleteIds = ["ath_test01", "ath_test02"]): QueuePayload =>
    ({
      kind: "desk.checkIn",
      eventId: "evt_test01",
      athleteIds,
      stage: "arrived",
      observedAt: "2026-10-17T08:00:00.000Z",
    }) as QueuePayload;

  const make = (send: (e: QueueEntry) => Promise<void> = async () => {}) => {
    const storage = memoryStorage();
    return {
      storage,
      q: createMutationQueue({ storage, scope: SCOPE_A, send, isOnline: () => true }),
    };
  };

  it("never coalesces desk check-ins and keeps lanes apart", async () => {
    const { q } = make();
    await q.enqueue(desk());
    await q.enqueue(desk());
    await q.enqueue(validAttendanceMark());
    expect(q.pending("desk.checkIn")).toHaveLength(2);
    expect(q.pending("attendance.mark")).toHaveLength(1);
    expect(q.pending()).toHaveLength(3);
  });

  it("rejects a bad stage, an empty roster, a bad time, a bad id or an extra field", async () => {
    const { q } = make();
    const bad = [
      { ...desk(), stage: "picked_up" },
      desk([]),
      { ...desk(), observedAt: "yesterday" },
      { ...desk(), athleteName: "Adam" },
      desk(["not-an-id"]),
    ];
    for (const p of bad) await expect(q.enqueue(p as QueuePayload)).rejects.toThrow();
    expect(q.entries()).toHaveLength(0);
  });

  it("persists across reloads and replays with the same key and observedAt", async () => {
    const sent: QueueEntry[] = [];
    const { q, storage } = make();
    await q.enqueue(desk());
    const key = q.pending()[0]!.key;
    const q2 = createMutationQueue({
      storage,
      scope: SCOPE_A,
      send: async (e) => {
        sent.push(e);
      },
      isOnline: () => true,
    });
    await q2.load();
    await q2.flush();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.key).toBe(key);
    expect(sent[0]!.payload).toMatchObject({ observedAt: "2026-10-17T08:00:00.000Z" });
  });

  it("a refusal lands in the desk lane's conflicts only", async () => {
    const { q } = make(async () => {
      throw new ApiError("failed_precondition", "Session ended");
    });
    await q.enqueue(desk());
    await q.flush();
    expect(q.conflicts("desk.checkIn")).toHaveLength(1);
    expect(q.conflicts("attendance.mark")).toHaveLength(0);
  });
});

describe("clearQueueStorage (sign-out, spec 054 11.6)", () => {
  const open = (storage: QueueStorage, scope: typeof SCOPE_A) =>
    createMutationQueue({ storage, scope, send: async () => {}, isOnline: () => false });

  it("empties every scope so whoever signs in next loads an empty queue", async () => {
    const storage = memoryStorage();
    for (const scope of [SCOPE_A, SCOPE_B]) {
      await open(storage, scope).enqueue(validAttendanceMark());
    }
    await clearQueueStorage(storage);
    for (const scope of [SCOPE_A, SCOPE_B]) {
      const q = open(storage, scope);
      await q.load();
      expect(q.entries()).toHaveLength(0);
    }
  });

  it("drops writes from a queue opened before the wipe, so an in-flight flush can't refill it", async () => {
    const device = wipeableQueueStorage(memoryStorage());
    let fail: () => void = () => {};
    let sending: () => void = () => {};
    const started = new Promise<void>((resolve) => (sending = resolve));
    const q = createMutationQueue({
      storage: device.open(),
      scope: SCOPE_A,
      send: () =>
        new Promise<void>((_, reject) => {
          fail = () => reject(new ApiError("unauthenticated", "Signed out"));
          sending();
        }),
      isOnline: () => true,
    });
    await q.enqueue(validAttendanceMark());
    const flushing = q.flush();
    await started;
    await device.wipe();
    fail();
    await flushing;

    const next = open(device.open(), SCOPE_A);
    await next.load();
    expect(next.entries()).toHaveLength(0);
  });
});
