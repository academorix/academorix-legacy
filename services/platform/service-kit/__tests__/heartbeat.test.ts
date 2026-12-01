import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DELIVERY_STUCK_MS,
  EMERGENCY_LOOKBACK_MS,
  EMERGENCY_STUCK_MS,
  HEARTBEAT_TIMEOUT_MS,
  deliveryPathHealthy,
  emergencyPathReady,
  pendingTooLong,
  pingHeartbeat,
  runThenBeat,
  type HeartbeatFailure,
  type HeartbeatLog,
} from "../heartbeat";

/* Pure: no Encore runtime, no network. fetch and the logger are mocks. */

const URL_SENTINEL =
  "https://uptime.example.test/api/v1/heartbeat/sentinel-heartbeat-ab12cd-never-printed";

const logs = () => {
  const calls: { code: string; fields: { beat: string; status: HeartbeatFailure } }[] = [];
  const log: HeartbeatLog = (code, fields) => {
    calls.push({ code, fields });
  };
  return { calls, log };
};

afterEach(() => vi.useRealTimers());

describe("pingHeartbeat", () => {
  it("skips silently when the URL is unset or empty: no fetch, no log", async () => {
    const f = vi.fn();
    const { calls, log } = logs();
    expect(await pingHeartbeat("scheduler", undefined, log, f)).toBe("skipped");
    expect(await pingHeartbeat("scheduler", "", log, f)).toBe("skipped");
    expect(await pingHeartbeat("scheduler", "   ", log, f)).toBe("skipped");
    expect(f).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it("makes one GET with an abort signal and sends nothing else", async () => {
    const f = vi.fn(async () => new Response(null, { status: 200 }));
    const { calls, log } = logs();
    expect(await pingHeartbeat("notifications", URL_SENTINEL, log, f as never)).toBe("ok");
    expect(f).toHaveBeenCalledTimes(1);
    const [target, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(target).toBe(URL_SENTINEL);
    expect(init.method).toBe("GET");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(Object.keys(init).sort()).toEqual(["method", "signal"]);
    expect(calls).toEqual([]);
  });

  it("makes a single attempt on a non-2xx answer, logging only the code, beat and status", async () => {
    const f = vi.fn(async () => new Response(null, { status: 502 }));
    const { calls, log } = logs();
    expect(await pingHeartbeat("emergency", URL_SENTINEL, log, f as never)).toBe("failed");
    expect(f).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([
      { code: "heartbeat_ping_failed", fields: { beat: "emergency", status: 502 } },
    ]);
  });

  it("makes a single attempt on a network error and never logs the error text (it may hold the URL)", async () => {
    const f = vi.fn(async () => {
      throw new TypeError(`fetch failed for ${URL_SENTINEL}`);
    });
    const { calls, log } = logs();
    expect(await pingHeartbeat("scheduler", URL_SENTINEL, log, f as never)).toBe("failed");
    expect(f).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([
      { code: "heartbeat_ping_failed", fields: { beat: "scheduler", status: "network" } },
    ]);
  });

  it("aborts after 5 seconds and reports a timeout, once", async () => {
    vi.useFakeTimers();
    const f = vi.fn(
      (_u: string, init: RequestInit) =>
        new Promise<Response>((_res, rej) => {
          init.signal?.addEventListener("abort", () => {
            const e = new Error(`aborted ${URL_SENTINEL}`);
            e.name = "AbortError";
            rej(e);
          });
        }),
    );
    const { calls, log } = logs();
    const done = pingHeartbeat("notifications", URL_SENTINEL, log, f as never);
    await vi.advanceTimersByTimeAsync(HEARTBEAT_TIMEOUT_MS - 1);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await done).toBe("failed");
    expect(f).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([
      { code: "heartbeat_ping_failed", fields: { beat: "notifications", status: "timeout" } },
    ]);
  });

  it("never puts the URL (or any part of it) in a log line or the result", async () => {
    const failing = [
      vi.fn(async () => new Response(null, { status: 500 })),
      vi.fn(async () => {
        throw new Error(URL_SENTINEL);
      }),
    ];
    for (const f of failing) {
      const { calls, log } = logs();
      const result = await pingHeartbeat("emergency", URL_SENTINEL, log, f as never);
      const everything = JSON.stringify({ calls, result });
      expect(everything).not.toContain("sentinel-heartbeat");
      expect(everything).not.toContain("uptime.example.test");
    }
  });

  it("clears its timer after a quick answer", async () => {
    vi.useFakeTimers();
    const f = vi.fn(async () => new Response(null, { status: 204 }));
    const { log } = logs();
    await pingHeartbeat("scheduler", URL_SENTINEL, log, f as never);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("health predicates", () => {
  const clean = { queuedLate: 0, retryLate: 0, sendingStale: 0, outboxUnpublished: 0 };

  it("the delivery path is healthy only when nothing is stuck", () => {
    expect(deliveryPathHealthy(clean)).toBe(true);
    expect(deliveryPathHealthy({ ...clean, queuedLate: 1 })).toBe(false);
    expect(deliveryPathHealthy({ ...clean, retryLate: 3 })).toBe(false);
    expect(deliveryPathHealthy({ ...clean, sendingStale: 1 })).toBe(false);
    expect(deliveryPathHealthy({ ...clean, outboxUnpublished: 2 })).toBe(false);
  });

  it("emergency fan-out is ready only when no alert is stuck mid hand-off", () => {
    expect(emergencyPathReady({ handoffStuck: 0 })).toBe(true);
    expect(emergencyPathReady({ handoffStuck: 1 })).toBe(false);
  });

  it("emergency fan-out is not ready while a recipient is not delivered and unacknowledged (ACA-2242)", () => {
    expect(emergencyPathReady({ handoffStuck: 0, notDelivered: 0 })).toBe(true);
    expect(emergencyPathReady({ handoffStuck: 0, notDelivered: 1 })).toBe(false);
    expect(emergencyPathReady({ handoffStuck: 1, notDelivered: 0 })).toBe(false);
  });

  it("pendingTooLong is strictly over the limit; nothing pending is never too long", () => {
    const now = 1_000_000_000;
    expect(pendingTooLong(null, now, DELIVERY_STUCK_MS)).toBe(false);
    expect(pendingTooLong(now - DELIVERY_STUCK_MS, now, DELIVERY_STUCK_MS)).toBe(false);
    expect(pendingTooLong(now - DELIVERY_STUCK_MS - 1, now, DELIVERY_STUCK_MS)).toBe(true);
    expect(pendingTooLong(now - EMERGENCY_STUCK_MS - 1, now, EMERGENCY_STUCK_MS)).toBe(true);
    expect(pendingTooLong(now - 30_000, now, EMERGENCY_STUCK_MS)).toBe(false);
  });

  it("holds the thresholds the brief gives", () => {
    expect(DELIVERY_STUCK_MS).toBe(10 * 60_000);
    expect(EMERGENCY_STUCK_MS).toBe(2 * 60_000);
    expect(EMERGENCY_LOOKBACK_MS).toBeGreaterThan(EMERGENCY_STUCK_MS);
    expect(HEARTBEAT_TIMEOUT_MS).toBe(5_000);
  });
});

describe("runThenBeat (ACA-2933: critical cron heartbeats)", () => {
  it("runs the work, then pings once, and returns the work's answer unchanged", async () => {
    const order: string[] = [];
    const f = vi.fn(async () => {
      order.push("ping");
      return new Response(null, { status: 200 });
    });
    const { calls, log } = logs();
    const out = await runThenBeat(
      "late-pickups",
      URL_SENTINEL,
      log,
      async () => {
        order.push("work");
        return { sessions: 3 };
      },
      f as never,
    );
    expect(out).toEqual({ sessions: 3 });
    expect(order).toEqual(["work", "ping"]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([]);
  });

  it("never pings when the work throws, and passes the error on untouched", async () => {
    const f = vi.fn(async () => new Response(null, { status: 200 }));
    const { calls, log } = logs();
    const boom = new Error("database unavailable");
    await expect(
      runThenBeat(
        "commerce-relay",
        URL_SENTINEL,
        log,
        async () => {
          throw boom;
        },
        f as never,
      ),
    ).rejects.toBe(boom);
    expect(f).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it("runs the work and pings nothing when the URL is unset (local, test, staging)", async () => {
    const f = vi.fn();
    const { calls, log } = logs();
    const work = vi.fn(async () => 7);
    expect(await runThenBeat("reconcile", undefined, log, work, f as never)).toBe(7);
    expect(work).toHaveBeenCalledTimes(1);
    expect(f).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it("a failed ping is logged value-free and does not fail the cron", async () => {
    const f = vi.fn(async () => {
      throw new TypeError(`fetch failed for ${URL_SENTINEL}`);
    });
    const { calls, log } = logs();
    expect(
      await runThenBeat("account-erase", URL_SENTINEL, log, async () => "done", f as never),
    ).toBe("done");
    expect(calls).toEqual([
      { code: "heartbeat_ping_failed", fields: { beat: "account-erase", status: "network" } },
    ]);
    expect(JSON.stringify(calls)).not.toContain("sentinel-heartbeat");
  });
});
