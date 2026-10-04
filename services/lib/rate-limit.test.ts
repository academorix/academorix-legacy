import type { IntKeyspace } from "encore.dev/storage/cache";
import { describe, expect, it } from "vitest";

import {
  clientIpFrom,
  consume,
  countMiss,
  hit,
  rateLimitKey,
  spent,
  RATE_LIMITED,
  type RateLimitKey,
  type RateLimitRule,
} from "./rate-limit";

/*
 * The shared fixed-window limiter, over an in-memory stand-in for the cache keyspace: no
 * infrastructure, so these pin the rule itself (window maths, hashed keys, fail-open).
 */

function memoryCounter(opts: { broken?: boolean } = {}) {
  const store = new Map<string, number>();
  const id = (k: RateLimitKey) => `${k.bucket}/${k.key}/${k.window}`;
  const counter = {
    async increment(k: RateLimitKey, by: number) {
      if (opts.broken) throw new Error("cache down");
      const n = (store.get(id(k)) ?? 0) + by;
      store.set(id(k), n);
      return n;
    },
    async get(k: RateLimitKey) {
      if (opts.broken) throw new Error("cache down");
      return store.get(id(k));
    },
  };
  return { store, counter: counter as unknown as IntKeyspace<RateLimitKey> };
}

const RULE: RateLimitRule = { bucket: "test-ip", max: 3, windowMs: 60_000 };
const T0 = 1_700_000_040_000; // 40 s into a minute window

describe("clientIpFrom", () => {
  it("takes the first X-Forwarded-For hop, else X-Real-IP, else unknown", () => {
    expect(clientIpFrom({ "x-forwarded-for": "203.0.113.9, 10.0.0.1, 10.0.0.2" })).toBe(
      "203.0.113.9",
    );
    expect(clientIpFrom({ "x-forwarded-for": ["198.51.100.4"] })).toBe("198.51.100.4");
    expect(clientIpFrom({ "x-real-ip": " 192.0.2.7 " })).toBe("192.0.2.7");
    expect(clientIpFrom({})).toBe("unknown");
  });
});

describe("consume / hit", () => {
  it("allows max hits per window, then refuses with the seconds left in the window", async () => {
    const { counter } = memoryCounter();
    for (let i = 0; i < RULE.max; i++)
      expect(await consume(counter, RULE, "203.0.113.1", T0)).toEqual({
        allowed: true,
        retryAfter: 0,
      });
    expect(await consume(counter, RULE, "203.0.113.1", T0)).toEqual({
      allowed: false,
      retryAfter: 20,
    });
    // another address and the next window are unaffected
    expect((await consume(counter, RULE, "203.0.113.2", T0)).allowed).toBe(true);
    expect((await consume(counter, RULE, "203.0.113.1", T0 + RULE.windowMs)).allowed).toBe(true);
  });

  it("hit throws resource_exhausted with the stable message", async () => {
    const { counter } = memoryCounter();
    for (let i = 0; i < RULE.max; i++) await hit(counter, RULE, "x", T0);
    await expect(hit(counter, RULE, "x", T0)).rejects.toMatchObject({
      code: "resource_exhausted",
      message: RATE_LIMITED,
    });
  });

  it("never stores the raw value", async () => {
    const { store, counter } = memoryCounter();
    await consume(counter, RULE, "203.0.113.77", T0);
    expect([...store.keys()].join()).not.toContain("203.0.113.77");
    expect(rateLimitKey(RULE, "203.0.113.77", T0).key).toMatch(/^[0-9a-f]{32}$/);
  });

  it("fails open when the cache is down", async () => {
    const { counter } = memoryCounter({ broken: true });
    for (let i = 0; i < RULE.max + 2; i++) await hit(counter, RULE, "x", T0);
    expect(await spent(counter, RULE, "x", T0)).toBe(false);
  });
});

describe("spent / countMiss (miss-only limits)", () => {
  it("is not spent until max misses are counted, and reading does not count", async () => {
    const { counter } = memoryCounter();
    for (let i = 0; i < 5; i++) expect(await spent(counter, RULE, "ip", T0)).toBe(false);
    for (let i = 0; i < RULE.max - 1; i++) await countMiss(counter, RULE, "ip", T0);
    expect(await spent(counter, RULE, "ip", T0)).toBe(false);
    await countMiss(counter, RULE, "ip", T0);
    expect(await spent(counter, RULE, "ip", T0)).toBe(true);
    expect(await spent(counter, RULE, "ip", T0 + RULE.windowMs)).toBe(false);
  });
});
