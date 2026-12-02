import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  DSL_ROTA_DELAYED_LOG,
  DSL_ROTA_DELAYED_SUMMARY,
  DSL_ROTA_DELIVERY_THRESHOLDS,
  DSL_ROTA_MAX_RETRIES,
  DSL_ROTA_RETRY_POLICY,
  DSL_ROTA_SUBSCRIPTION,
  PENDING_LIMIT,
  PENDING_MAX_AGE_MS,
  addPending,
  delayIncident,
  deliveryReading,
  dslRotaHealth,
  durationMs,
  evaluateDelivery,
  markChanged,
  messageTime,
  removePending,
  retryingCount,
  retrySchedule,
  trackDelivery,
  willDeadLetter,
  type DeliveryStore,
  type DslRotaRaisedMark,
  type PendingEntry,
} from "../modules/dsl_rota/functions/dsl-rota-delivery-model";

/*
 * ACA-2933 (freeze promotion #7): the `safety-dsl-rota` delivery monitor. The threshold logic is
 * pure; the incident carries no child, tenant, person, grant or message detail; one dead letter
 * raises once, not on every tick.
 */

const MIN = 60_000;
const T0 = Date.parse("2026-11-30T12:00:00.000Z");

/** An in-memory store with the production store's semantics, and a write log. */
function memoryStore() {
  const s = { pending: [] as PendingEntry[], late: undefined as number | undefined, dead: 0 };
  const writes: string[] = [];
  const store: DeliveryStore = {
    async addPending(entry) {
      writes.push("pending");
      s.pending = addPending(s.pending, entry, entry.at);
    },
    async removePending(id) {
      writes.push("remove");
      s.pending = removePending(s.pending, id);
    },
    async countDeadLetter() {
      writes.push("dead");
      s.dead += 1;
    },
    async noteLateArrival(ageMs) {
      writes.push("late");
      if (s.late === undefined || ageMs > s.late) s.late = ageMs;
    },
  };
  return { s, store, writes };
}

/** One cron tick over a store: what it raises and the mark it keeps. */
function tick(
  s: { pending: PendingEntry[]; late: number | undefined; dead: number },
  mark: DslRotaRaisedMark | undefined,
  now: number,
) {
  const reading = deliveryReading(s.pending, s.late, s.dead, now);
  const { raise, next } = evaluateDelivery(reading, mark);
  return { raise, next, reading };
}

describe("thresholds (config, not secrets)", () => {
  it("defaults to oldest over 10 minutes, any dead letter, or any message retrying", () => {
    expect(DSL_ROTA_DELIVERY_THRESHOLDS).toEqual({
      oldestUndeliveredMs: 10 * MIN,
      deadLetters: 0,
      retryingMessages: 0,
    });
    expect(Object.isFrozen(DSL_ROTA_DELIVERY_THRESHOLDS)).toBe(true);
  });

  it("raises nothing at or under the thresholds", () => {
    const at = evaluateDelivery({ oldestUndeliveredMs: 10 * MIN, deadLetters: 0 }, undefined);
    expect(at.raise).toEqual([]);
    expect(evaluateDelivery({ oldestUndeliveredMs: null, deadLetters: 0 }, null).raise).toEqual([]);
  });

  it("raises past either threshold, and honours other thresholds", () => {
    expect(
      evaluateDelivery({ oldestUndeliveredMs: 10 * MIN + 1, deadLetters: 0 }, undefined).raise,
    ).toEqual(["oldest_undelivered"]);
    expect(
      evaluateDelivery({ oldestUndeliveredMs: null, deadLetters: 1 }, undefined).raise,
    ).toEqual(["dead_letter"]);
    expect(
      evaluateDelivery({ oldestUndeliveredMs: 30 * MIN, deadLetters: 2 }, undefined).raise,
    ).toEqual(["oldest_undelivered", "dead_letter"]);
    const loose = { oldestUndeliveredMs: 60 * MIN, deadLetters: 5, retryingMessages: 5 };
    expect(
      evaluateDelivery({ oldestUndeliveredMs: 30 * MIN, deadLetters: 5 }, undefined, loose).raise,
    ).toEqual([]);
  });
});

describe("dedupe: raised once per episode, not on every tick", () => {
  it("one dead letter raises once over many ticks", () => {
    let mark: DslRotaRaisedMark | undefined;
    const raised: string[] = [];
    for (let i = 0; i < 30; i++) {
      const r = evaluateDelivery({ oldestUndeliveredMs: null, deadLetters: 1 }, mark);
      raised.push(...r.raise);
      mark = r.next;
    }
    expect(raised).toEqual(["dead_letter"]);
  });

  it("a further dead letter raises again; an expired counter lowers the mark", () => {
    let r = evaluateDelivery({ oldestUndeliveredMs: null, deadLetters: 1 }, undefined);
    r = evaluateDelivery({ oldestUndeliveredMs: null, deadLetters: 1 }, r.next);
    expect(r.raise).toEqual([]);
    r = evaluateDelivery({ oldestUndeliveredMs: null, deadLetters: 2 }, r.next);
    expect(r.raise).toEqual(["dead_letter"]);
    r = evaluateDelivery({ oldestUndeliveredMs: null, deadLetters: 0 }, r.next);
    expect(r.raise).toEqual([]);
    expect(r.next.deadLetters).toBe(0);
    r = evaluateDelivery({ oldestUndeliveredMs: null, deadLetters: 1 }, r.next);
    expect(r.raise).toEqual(["dead_letter"]);
  });

  it("the oldest-undelivered alert raises once, and again only after recovering", () => {
    let mark: DslRotaRaisedMark | undefined;
    const raised: string[] = [];
    for (const age of [5, 11, 12, 20, 40, 3, 4, 15, 16]) {
      const r = evaluateDelivery({ oldestUndeliveredMs: age * MIN, deadLetters: 0 }, mark);
      raised.push(...r.raise);
      mark = r.next;
    }
    expect(raised).toEqual(["oldest_undelivered", "oldest_undelivered"]);
  });

  it("writes the mark only when it changed", () => {
    expect(markChanged(undefined, { oldestRaised: false, deadLetters: 0 })).toBe(false);
    expect(markChanged(undefined, { oldestRaised: true, deadLetters: 0 })).toBe(true);
    expect(
      markChanged({ oldestRaised: true, deadLetters: 1 }, { oldestRaised: true, deadLetters: 1 }),
    ).toBe(false);
    expect(
      markChanged({ oldestRaised: true, deadLetters: 1 }, { oldestRaised: true, deadLetters: 2 }),
    ).toBe(true);
  });
});

describe("the reading", () => {
  it("takes the oldest retrying message, or a late arrival when larger", () => {
    const pending = [
      { id: "m2", at: T0 - 3 * MIN },
      { id: "m1", at: T0 - 12 * MIN },
    ];
    expect(deliveryReading(pending, undefined, undefined, T0)).toEqual({
      oldestUndeliveredMs: 12 * MIN,
      deadLetters: 0,
    });
    expect(deliveryReading(pending, 25 * MIN, 3, T0)).toEqual({
      oldestUndeliveredMs: 25 * MIN,
      deadLetters: 3,
    });
    expect(deliveryReading([], undefined, undefined, T0)).toEqual({
      oldestUndeliveredMs: null,
      deadLetters: 0,
    });
  });

  it("treats a future event time as age 0 and ignores an entry past the max age", () => {
    expect(deliveryReading([{ id: "f", at: T0 + MIN }], null, null, T0).oldestUndeliveredMs).toBe(
      0,
    );
    expect(
      deliveryReading([{ id: "old", at: T0 - PENDING_MAX_AGE_MS - 1 }], null, null, T0)
        .oldestUndeliveredMs,
    ).toBeNull();
  });
});

describe("the retrying list", () => {
  it("adds a message once, keeping its first time", () => {
    let list = addPending([], { id: "a", at: T0 }, T0);
    list = addPending(list, { id: "a", at: T0 + MIN }, T0 + MIN);
    expect(list).toEqual([{ id: "a", at: T0 }]);
    expect(removePending(list, "a")).toEqual([]);
    expect(removePending(undefined, "a")).toEqual([]);
  });

  it("keeps the oldest when full, and drops entries past the max age", () => {
    let list: PendingEntry[] = [];
    for (let i = 0; i < PENDING_LIMIT + 10; i++)
      list = addPending(list, { id: `m${i}`, at: T0 + i * 1000 }, T0 + i * 1000);
    expect(list).toHaveLength(PENDING_LIMIT);
    expect(list[0]).toEqual({ id: "m0", at: T0 });
    const later = T0 + PENDING_MAX_AGE_MS + 10 * MIN;
    expect(addPending(list, { id: "new", at: later }, later)).toEqual([{ id: "new", at: later }]);
  });
});

describe("dead letters and event times", () => {
  it("counts a failure of the last allowed attempt only (16 retries: attempt 17)", () => {
    expect(DSL_ROTA_MAX_RETRIES).toBe(16);
    expect(willDeadLetter(1)).toBe(false);
    expect(willDeadLetter(16)).toBe(false);
    expect(willDeadLetter(17)).toBe(true);
    expect(willDeadLetter(null)).toBe(false);
    expect(willDeadLetter(3, 2)).toBe(true);
  });

  it("reads occurredAt, falling back when it is missing or unreadable", () => {
    expect(messageTime("2026-11-30T12:00:00.000Z", 1)).toBe(T0);
    expect(messageTime("not a time", 7)).toBe(7);
    expect(messageTime(undefined, 7)).toBe(7);
  });
});

describe("the incident carries no child data", () => {
  const ids = {
    tenant: "ten_7f3a9c",
    user: "usr_51bd02",
    grant: "grt_aa01",
    athlete: "ath_child01",
    message: "msg-tenant-ten_7f3a9c",
  };

  it("is fixed words, the subscription, the reasons and two counts", () => {
    const pending = [{ id: ids.message, at: T0 - 42 * MIN }];
    const reading = deliveryReading(pending, undefined, 2, T0);
    const incident = delayIncident(reading, ["oldest_undelivered", "dead_letter"]);
    expect(incident).toEqual({
      summary: "safeguarding routing delayed",
      subscription: "safety-dsl-rota",
      reasons: ["oldest_undelivered", "dead_letter"],
      oldestUndeliveredMinutes: 42,
      deadLetters: 2,
    });
    expect(Object.keys(incident).sort()).toEqual(
      ["deadLetters", "oldestUndeliveredMinutes", "reasons", "subscription", "summary"].sort(),
    );
    const text = JSON.stringify(incident);
    for (const v of Object.values(ids)) expect(text).not.toContain(v);
    expect(text).not.toMatch(/tenant|user|grant|athlete|child|case|name|email|phone/i);
    expect(DSL_ROTA_DELAYED_SUMMARY).toBe("safeguarding routing delayed");
    expect(DSL_ROTA_SUBSCRIPTION).toBe("safety-dsl-rota");
  });

  it("the store keeps message ids and times only, never the event", async () => {
    const { s, store } = memoryStore();
    const event = {
      version: 1,
      tenantId: ids.tenant,
      userId: ids.user,
      grantId: ids.grant,
      role: "dsl",
      occurredAt: new Date(T0).toISOString(),
    };
    await expect(
      trackDelivery(
        { messageId: "m-1", attempt: 1 },
        messageTime(event.occurredAt, T0),
        async () => {
          throw new Error(`iam down for ${event.userId}`);
        },
        { store, log: () => undefined, now: () => T0 },
      ),
    ).rejects.toThrow();
    const kept = JSON.stringify(s);
    for (const v of [ids.tenant, ids.user, ids.grant]) expect(kept).not.toContain(v);
  });
});

describe("trackDelivery", () => {
  const ok = async () => undefined;
  const fail = async () => {
    throw new Error("rota write failed");
  };

  it("a first attempt that succeeds writes nothing", async () => {
    const { s, store, writes } = memoryStore();
    await trackDelivery({ messageId: "m", attempt: 1 }, T0, ok, {
      store,
      log: () => undefined,
      now: () => T0,
    });
    expect(writes).toEqual([]);
    expect(s.pending).toEqual([]);
  });

  it("a failure is kept and thrown on; a later success drops it", async () => {
    const { s, store } = memoryStore();
    const deps = { store, log: () => undefined, now: () => T0 };
    await expect(trackDelivery({ messageId: "m", attempt: 1 }, T0, fail, deps)).rejects.toThrow(
      "rota write failed",
    );
    expect(s.pending).toEqual([{ id: "m", at: T0 }]);
    await expect(trackDelivery({ messageId: "m", attempt: 2 }, T0, fail, deps)).rejects.toThrow();
    expect(s.pending).toHaveLength(1);
    await trackDelivery({ messageId: "m", attempt: 3 }, T0, ok, deps);
    expect(s.pending).toEqual([]);
    expect(s.dead).toBe(0);
  });

  it("a failed last attempt counts one dead letter and drops the message", async () => {
    const { s, store } = memoryStore();
    const deps = { store, log: () => undefined, now: () => T0, maxRetries: 2 };
    await expect(trackDelivery({ messageId: "m", attempt: 2 }, T0, fail, deps)).rejects.toThrow();
    expect(s.pending).toHaveLength(1);
    await expect(trackDelivery({ messageId: "m", attempt: 3 }, T0, fail, deps)).rejects.toThrow();
    expect(s.pending).toEqual([]);
    expect(s.dead).toBe(1);
  });

  it("notes a message that arrives already late", async () => {
    const { s, store } = memoryStore();
    await trackDelivery({ messageId: "m", attempt: 1 }, T0 - 25 * MIN, ok, {
      store,
      log: () => undefined,
      now: () => T0,
    });
    expect(s.late).toBe(25 * MIN);
    expect(s.pending).toEqual([]);
  });

  it("a store failure is logged value-free and never changes the handler's answer", async () => {
    const logs: unknown[] = [];
    const broken: DeliveryStore = {
      addPending: () => Promise.reject(new Error("cache down")),
      removePending: () => Promise.reject(new Error("cache down")),
      countDeadLetter: () => Promise.reject(new Error("cache down")),
      noteLateArrival: () => Promise.reject(new Error("cache down")),
    };
    const deps = { store: broken, log: (c: string, f: object) => logs.push([c, f]), now: () => T0 };
    await expect(trackDelivery({ messageId: "m", attempt: 1 }, T0, fail, deps)).rejects.toThrow(
      "rota write failed",
    );
    await trackDelivery({ messageId: "m", attempt: 2 }, T0 - 30 * MIN, ok, deps);
    expect(logs).toEqual([
      ["dsl_rota_delivery_monitor_store_failed", { step: "pending" }],
      ["dsl_rota_delivery_monitor_store_failed", { step: "late" }],
      ["dsl_rota_delivery_monitor_store_failed", { step: "remove" }],
    ]);
  });

  it("end to end: a stuck message raises once as it passes 10 minutes, a dead letter once", async () => {
    const { s, store } = memoryStore();
    let now = T0;
    const deps = { store, log: () => undefined, now: () => now, maxRetries: 3 };
    let mark: DslRotaRaisedMark | undefined;
    const raised: string[] = [];
    const run = () => {
      const r = tick(s, mark, now);
      raised.push(...r.raise);
      mark = r.next;
    };
    for (let attempt = 1; attempt <= 4; attempt++) {
      await expect(trackDelivery({ messageId: "m", attempt }, T0, fail, deps)).rejects.toThrow();
      for (let m = 0; m < 5; m++) {
        now += MIN;
        run();
      }
    }
    for (let m = 0; m < 20; m++) {
      now += MIN;
      run();
    }
    expect(s.dead).toBe(1);
    expect(raised).toEqual(["oldest_undelivered", "dead_letter"]);
  });
});

describe("the retry policy (about an hour, then a dead letter)", () => {
  it("is pinned: 10 s doubling to 5 min, 16 retries", () => {
    expect(DSL_ROTA_RETRY_POLICY).toEqual({ minBackoff: "10s", maxBackoff: "5m", maxRetries: 16 });
    expect(Object.isFrozen(DSL_ROTA_RETRY_POLICY)).toBe(true);
    expect(durationMs("10s")).toBe(10_000);
    expect(durationMs("5m")).toBe(300_000);
    expect(() => durationMs("five minutes")).toThrow();
  });

  it("the last attempt lands near one hour: 310 s, then 11 × 300 s = 3610 s", () => {
    const { waitsMs, lastAttemptAfterMs } = retrySchedule(DSL_ROTA_RETRY_POLICY);
    expect(waitsMs.map((w) => w / 1000)).toEqual([
      10, 20, 40, 80, 160, 300, 300, 300, 300, 300, 300, 300, 300, 300, 300, 300,
    ]);
    expect(lastAttemptAfterMs).toBe(3_610_000);
    expect(Math.abs(lastAttemptAfterMs - 60 * MIN)).toBeLessThanOrEqual(5 * MIN);
    // One retry fewer or more lands further from the hour.
    const fewer = retrySchedule({ ...DSL_ROTA_RETRY_POLICY, maxRetries: 15 }).lastAttemptAfterMs;
    const more = retrySchedule({ ...DSL_ROTA_RETRY_POLICY, maxRetries: 17 }).lastAttemptAfterMs;
    expect(fewer).toBe(3_310_000);
    expect(more).toBe(3_910_000);
    expect(Math.abs(fewer - 60 * MIN)).toBeGreaterThan(Math.abs(lastAttemptAfterMs - 60 * MIN));
    expect(Math.abs(more - 60 * MIN)).toBeGreaterThan(Math.abs(lastAttemptAfterMs - 60 * MIN));
  });

  it("a retrying entry is kept past the last attempt, and dropped well before a day", () => {
    const { lastAttemptAfterMs } = retrySchedule(DSL_ROTA_RETRY_POLICY);
    expect(PENDING_MAX_AGE_MS).toBeGreaterThan(lastAttemptAfterMs + 10 * MIN);
    expect(PENDING_MAX_AGE_MS).toBeLessThanOrEqual(2 * 60 * MIN);
  });
});

describe("routing health (what the Pub/Sub canary reads before it pings)", () => {
  const read = (oldest: number | null, dead = 0) => ({
    oldestUndeliveredMs: oldest,
    deadLetters: dead,
  });

  it("is healthy only with no delay, no retry and no dead letter past the limits", () => {
    expect(dslRotaHealth(read(null), 0)).toEqual({
      healthy: true,
      reasons: [],
      oldestUndeliveredMinutes: null,
      retryingMessages: 0,
      deadLetters: 0,
    });
    expect(dslRotaHealth(read(10 * MIN), 0).healthy).toBe(true);
    expect(dslRotaHealth(read(10 * MIN + 1), 0).reasons).toEqual(["routing_delayed"]);
    expect(dslRotaHealth(read(2 * MIN), 1).reasons).toEqual(["failed_attempts"]);
    expect(dslRotaHealth(read(null, 1), 0).reasons).toEqual(["dead_letter"]);
    expect(dslRotaHealth(read(42 * MIN, 3), 2)).toEqual({
      healthy: false,
      reasons: ["routing_delayed", "failed_attempts", "dead_letter"],
      oldestUndeliveredMinutes: 42,
      retryingMessages: 2,
      deadLetters: 3,
    });
  });

  it("honours other thresholds and ignores a nonsense retry count", () => {
    const loose = { oldestUndeliveredMs: 60 * MIN, deadLetters: 2, retryingMessages: 3 };
    expect(dslRotaHealth(read(30 * MIN, 2), 3, loose).healthy).toBe(true);
    expect(dslRotaHealth(read(null), Number.NaN).retryingMessages).toBe(0);
    expect(dslRotaHealth(read(null), -4).healthy).toBe(true);
  });

  it("is not deduped: a dead letter keeps it unhealthy on every read until the count is cleared", () => {
    for (let i = 0; i < 10; i++) expect(dslRotaHealth(read(null, 1), 0).healthy).toBe(false);
    expect(dslRotaHealth(read(null, 0), 0).healthy).toBe(true);
  });

  it("counts retrying messages, ignoring entries past the max age", () => {
    const pending = [
      { id: "a", at: T0 - MIN },
      { id: "b", at: T0 - 30 * MIN },
      { id: "old", at: T0 - PENDING_MAX_AGE_MS - 1 },
    ];
    expect(retryingCount(pending, T0)).toBe(2);
    expect(retryingCount(undefined, T0)).toBe(0);
  });

  it("carries the reasons and counts only: no message id, tenant, person or grant", () => {
    const pending = [{ id: "msg-ten_7f3a9c-usr_51bd02", at: T0 - 20 * MIN }];
    const h = dslRotaHealth(deliveryReading(pending, null, 1, T0), retryingCount(pending, T0));
    expect(Object.keys(h).sort()).toEqual(
      ["deadLetters", "healthy", "oldestUndeliveredMinutes", "reasons", "retryingMessages"].sort(),
    );
    const text = JSON.stringify(h);
    expect(text).not.toContain("ten_7f3a9c");
    expect(text).not.toContain("usr_51bd02");
    expect(text).not.toMatch(/tenant|user|grant|athlete|child|case|name|email|phone/i);
  });

  it("a failing message withholds health at once, before the 10-minute delay or a dead letter", async () => {
    const { s, store } = memoryStore();
    const deps = { store, log: () => undefined, now: () => T0 };
    await expect(
      trackDelivery(
        { messageId: "m", attempt: 1 },
        T0,
        async () => {
          throw new Error("iam down");
        },
        deps,
      ),
    ).rejects.toThrow();
    const h = dslRotaHealth(
      deliveryReading(s.pending, s.late, s.dead, T0),
      retryingCount(s.pending, T0),
    );
    expect(h.reasons).toEqual(["failed_attempts"]);
    await trackDelivery({ messageId: "m", attempt: 2 }, T0, async () => undefined, deps);
    expect(
      dslRotaHealth(deliveryReading(s.pending, s.late, s.dead, T0), retryingCount(s.pending, T0))
        .healthy,
    ).toBe(true);
  });
});

describe("wiring (source)", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const wiring = readFileSync(
    join(here, "../modules/read_model/listeners/wiring.listener.ts"),
    "utf8",
  );
  const binding = readFileSync(
    join(here, "../modules/dsl_rota/actions/dsl-rota-delivery.ts"),
    "utf8",
  );
  const cron = readFileSync(join(here, "../infra/cron.ts"), "utf8");

  it("the subscription runs through the monitor with the pinned retry policy", () => {
    const decl = /new Subscription\(grantChanged, "safety-dsl-rota", \{([\s\S]*?)\n\}\);/.exec(
      wiring,
    );
    expect(decl, "safety-dsl-rota subscription").not.toBeNull();
    expect(decl![1]).toContain("dslRotaDeliveryTracked(onGrantChanged)");
    // Encore's parser needs the literal; it must equal DSL_ROTA_RETRY_POLICY.
    const p = DSL_ROTA_RETRY_POLICY;
    expect(decl![1]).toContain(
      `retryPolicy: { minBackoff: "${p.minBackoff}", maxBackoff: "${p.maxBackoff}", maxRetries: ${p.maxRetries} }`,
    );
  });

  it("the check logs the diagnosis line with the incident fields only", () => {
    expect(binding).toContain(`error(DSL_ROTA_DELAYED_LOG, { ...incident })`);
    expect(DSL_ROTA_DELAYED_LOG).toBe("safety.dsl_rota_routing_delayed");
    // The service's crons are declared together in infra/cron.ts.
    expect(cron).toContain(`new CronJob("safety-dsl-rota-delivery-check"`);
  });

  it("the health read and the dead-letter clear are internal only", () => {
    for (const path of [
      "/internal/safety/dsl-rota-delivery/health",
      "/internal/safety/dsl-rota-delivery/dead-letters/clear",
    ]) {
      const decl = new RegExp(`\\{([^}]*)path: "${path}"`).exec(binding);
      expect(decl, path).not.toBeNull();
      expect(decl![1]).toContain("expose: false");
    }
  });
});
