/**
 * Pure tests of the Pub/Sub delivery canary (ACA-2933): the event, the kept mark, the state and
 * the public answer of `GET /health/pubsub`. No Encore runtime, no store, no network.
 */
import { describe, expect, it, vi } from "vitest";

import {
  CANARY_CACHE_MS,
  CANARY_STALE_MS,
  cachedPubsubHealth,
  canaryPing,
  canarySentAt,
  canaryState,
  deliveryOnTime,
  newestDelivery,
  pubsubHealth,
} from "./pubsub-canary-model";

const NOW = Date.parse("2026-11-30T21:00:00.000Z");

describe("the canary event", () => {
  it("is a version and a time only", () => {
    const ping = canaryPing(NOW);
    expect(ping).toEqual({ version: 1, sentAt: "2026-11-30T21:00:00.000Z" });
    expect(Object.keys(ping).sort()).toEqual(["sentAt", "version"]);
  });

  it("reads back its publish time, and refuses anything that is not one", () => {
    expect(canarySentAt(canaryPing(NOW))).toBe(NOW);
    expect(canarySentAt(null)).toBeNull();
    expect(canarySentAt("2026-11-30T21:00:00.000Z")).toBeNull();
    expect(canarySentAt({ version: 2, sentAt: "2026-11-30T21:00:00.000Z" })).toBeNull();
    expect(canarySentAt({ version: 1 })).toBeNull();
    expect(canarySentAt({ version: 1, sentAt: "not a time" })).toBeNull();
  });
});

describe("newestDelivery", () => {
  it("keeps the newer publish time; a redelivered old canary never moves the mark back", () => {
    expect(newestDelivery(undefined, NOW)).toBe(NOW);
    expect(newestDelivery(null, NOW)).toBe(NOW);
    expect(newestDelivery(NOW - 60_000, NOW)).toBe(NOW);
    expect(newestDelivery(NOW, NOW - 60_000)).toBe(NOW);
  });
});

describe("canaryState", () => {
  it("is unknown with nothing kept, ok inside 15 minutes, stale after", () => {
    expect(canaryState(undefined, NOW)).toBe("unknown");
    expect(canaryState(null, NOW)).toBe("unknown");
    expect(canaryState(Number.NaN, NOW)).toBe("unknown");
    expect(canaryState(NOW - CANARY_STALE_MS, NOW)).toBe("ok");
    expect(canaryState(NOW - CANARY_STALE_MS - 1, NOW)).toBe("stale");
    expect(canaryState(NOW + 5_000, NOW)).toBe("ok");
  });

  it("allows three missed 5-minute canaries", () => {
    expect(CANARY_STALE_MS).toBe(15 * 60_000);
  });
});

describe("deliveryOnTime", () => {
  it("pings only for a canary delivered inside the stale window", () => {
    expect(deliveryOnTime(NOW - 30_000, NOW)).toBe(true);
    expect(deliveryOnTime(NOW - CANARY_STALE_MS, NOW)).toBe(true);
    expect(deliveryOnTime(NOW - CANARY_STALE_MS - 1, NOW)).toBe(false);
  });
});

describe("pubsubHealth", () => {
  it("is ok while the newest delivery is fresh, and on a fresh environment", () => {
    expect(pubsubHealth(NOW - 60_000, NOW)).toEqual({
      ok: true,
      status: "ok",
      checks: { pubsub: "ok", store: "ok" },
      checkedAt: "2026-11-30T21:00:00.000Z",
    });
    expect(pubsubHealth(null, NOW)).toMatchObject({
      ok: true,
      status: "ok",
      checks: { pubsub: "unknown", store: "ok" },
    });
  });

  it("is degraded when the newest delivery is stale, or the store cannot be read", () => {
    expect(pubsubHealth(NOW - CANARY_STALE_MS - 1, NOW)).toMatchObject({
      ok: false,
      status: "degraded",
      checks: { pubsub: "stale", store: "ok" },
    });
    expect(pubsubHealth("fail", NOW)).toMatchObject({
      ok: false,
      status: "degraded",
      checks: { pubsub: "unknown", store: "fail" },
    });
  });

  it("carries words and a time only: no number, id or host", () => {
    const body = JSON.stringify(pubsubHealth(NOW - 60_000, NOW));
    expect(body).not.toContain(String(NOW - 60_000));
    expect(Object.keys(pubsubHealth(NOW, NOW)).sort()).toEqual([
      "checkedAt",
      "checks",
      "ok",
      "status",
    ]);
  });
});

describe("cachedPubsubHealth", () => {
  it("reads the store once per 15 seconds and shares the answer", async () => {
    let now = NOW;
    const read = vi.fn(async () => NOW - 60_000);
    const check = cachedPubsubHealth(read, () => now);
    await check();
    await check();
    expect(read).toHaveBeenCalledTimes(1);
    now += CANARY_CACHE_MS;
    await check();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("answers degraded (store fail) when the read throws, never rejects", async () => {
    const check = cachedPubsubHealth(
      async () => {
        throw new Error("redis down");
      },
      () => NOW,
    );
    await expect(check()).resolves.toMatchObject({ ok: false, checks: { store: "fail" } });
  });
});
