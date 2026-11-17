import type { IntKeyspace } from "encore.dev/storage/cache";
import { describe, expect, it } from "vitest";

import {
  RATE_LIMITED,
  edgeClientFrom,
  retryAfterOf,
  type RateLimitKey,
} from "../../../../../../../lib/rate-limit";
import {
  BEACON_NEEDS_EDGE_PROOF,
  BEACON_RULE,
  CONTENT_PUBLIC_RULE,
  COUNTS_RETENTION_DAYS,
  FALLBACK_RULE,
  PUBLIC_RULE,
  beaconRefusal,
  limitedAt,
} from "../limit-rule.function";

/* The public limits: the rules, and the 429 each public endpoint answers past its allowance. */

function memoryCounter() {
  const store = new Map<string, number>();
  const id = (k: RateLimitKey) => `${k.bucket}/${k.key}/${k.window}`;
  return {
    async increment(k: RateLimitKey, by: number) {
      const n = (store.get(id(k)) ?? 0) + by;
      store.set(id(k), n);
      return n;
    },
  } as unknown as IntKeyspace<RateLimitKey>;
}

const T0 = 1_700_000_040_000 + 40_000; // 40 s into a one-minute window

describe("public endpoint limits", () => {
  it.each([
    ["the four reads", PUBLIC_RULE],
    ["the redirect document", CONTENT_PUBLIC_RULE],
    ["the redirect-use beacon", BEACON_RULE],
    ["the fallback beacon", FALLBACK_RULE],
  ])(
    "%s: the next request past the allowance is refused with a 429 and when to retry",
    async (_n, rule) => {
      const counter = memoryCounter();
      const ip = "203.0.113.9";
      for (let i = 0; i < rule.max; i++) await limitedAt(counter, rule, ip, T0);
      const err = await limitedAt(counter, rule, ip, T0).catch((e: unknown) => e);
      expect(err).toMatchObject({ code: "resource_exhausted", message: RATE_LIMITED });
      expect(retryAfterOf(err)).toBe(20);
      // another visitor is not affected, and the next minute starts afresh
      await expect(limitedAt(counter, rule, "203.0.113.10", T0)).resolves.toBeUndefined();
      await expect(limitedAt(counter, rule, ip, T0 + 60_000)).resolves.toBeUndefined();
    },
  );

  it("the beacons are no looser than the reads, and each rule counts under its own bucket", () => {
    expect(BEACON_RULE.max).toBeLessThanOrEqual(PUBLIC_RULE.max);
    expect(FALLBACK_RULE.max).toBeLessThanOrEqual(BEACON_RULE.max);
    const buckets = [PUBLIC_RULE, CONTENT_PUBLIC_RULE, BEACON_RULE, FALLBACK_RULE].map(
      (r) => r.bucket,
    );
    expect(new Set(buckets).size).toBe(buckets.length);
  });

  it("the beacons need the edge proof: no proof = refused, proof = accepted", () => {
    expect(BEACON_NEEDS_EDGE_PROOF).toBe(true);
    expect(beaconRefusal(false)).toContain("Academorix website");
    expect(beaconRefusal(true)).toBeNull();
    // the rule can still be relaxed explicitly (local tooling), and is a no-op when trusted
    expect(beaconRefusal(false, false)).toBeNull();
    expect(beaconRefusal(true, true)).toBeNull();
  });

  it("a beacon is proven only by the shared secret (constant-time, 32+ characters, never a placeholder)", () => {
    const secret = "s".repeat(40);
    const headers = { "x-academorix-edge-proof": secret, "cf-connecting-ip": "203.0.113.9" };
    expect(edgeClientFrom(headers, secret).trusted).toBe(true);
    expect(
      edgeClientFrom({ ...headers, "x-academorix-edge-proof": "x".repeat(40) }, secret).trusted,
    ).toBe(false);
    expect(edgeClientFrom({ "cf-connecting-ip": "203.0.113.9" }, secret).trusted).toBe(false);
    // unset or placeholder secret on the server: nothing is proven
    expect(edgeClientFrom(headers, undefined).trusted).toBe(false);
    expect(
      edgeClientFrom({ ...headers, "x-academorix-edge-proof": "changeme" }, "changeme").trusted,
    ).toBe(false);
  });

  it("counter rows are kept for a bounded time", () => {
    expect(COUNTS_RETENTION_DAYS).toBeGreaterThanOrEqual(30);
    expect(COUNTS_RETENTION_DAYS).toBeLessThanOrEqual(365);
  });
});
