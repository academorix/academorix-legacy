import type { ServerResponse } from "node:http";

import { APIError } from "encore.dev/api";
import type { IntKeyspace } from "encore.dev/storage/cache";
import { describe, expect, it } from "vitest";

import {
  clientIpFrom,
  consume,
  edgeClientFrom,
  WORKER_EGRESS_FACTOR,
  countMiss,
  hit,
  limitNetworkOf,
  rateLimited,
  rateLimitedResponse,
  rateLimitKey,
  refusedRaw,
  registerEdgeProof,
  retryAfterOf,
  secondsLeft,
  spent,
  takeAttempt,
  takeNetworkAttempt,
  writeRateLimited,
  RATE_LIMITED,
  type RateLimitKey,
  type RateLimitRule,
} from "../rate-limit";
import { slidingCount } from "../rate-window";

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
    async decrement(k: RateLimitKey, by: number) {
      if (opts.broken) throw new Error("cache down");
      const n = (store.get(id(k)) ?? 0) - by;
      store.set(id(k), n);
      return n;
    },
  };
  return { store, counter: counter as unknown as IntKeyspace<RateLimitKey> };
}

const RULE: RateLimitRule = { bucket: "test-ip", max: 3, windowMs: 60_000 };
const T0 = 1_700_000_040_000; // opens a minute window (T0 % 60 s === 0)

describe("clientIpFrom", () => {
  const PROOF = "sentinel-edge-proof-0a1b2c3d-never-printed";
  const WORKER_IP = "2a06:98c0:3600::103";
  const withProof = (h: Record<string, string>) => ({ "x-academorix-edge-proof": PROOF, ...h });

  it("uses the connecting address and never a client-sent forwarded header", () => {
    expect(
      clientIpFrom({
        "cf-connecting-ip": "196.51.100.8",
        "x-forwarded-for": "1.2.3.4,196.51.100.8,162.159.122.118, 169.254.169.126",
      }),
    ).toBe("196.51.100.8");
    expect(clientIpFrom({ "x-forwarded-for": "203.0.113.9" })).toBe("unknown");
    expect(clientIpFrom({ "x-real-ip": "192.0.2.7" })).toBe("unknown");
    expect(clientIpFrom({})).toBe("unknown");
  });

  it("trusted only with our Workers' proof; a wrong, short or unset secret is never trusted", () => {
    const h = withProof({ "cf-connecting-ip": WORKER_IP, "x-forwarded-for": "203.0.113.9" });
    expect(edgeClientFrom(h, PROOF)).toEqual({ ip: "203.0.113.9", trusted: true });
    expect(edgeClientFrom(h, `${PROOF}-other`)).toEqual({ ip: WORKER_IP, trusted: false });
    expect(edgeClientFrom(h, "short")).toEqual({ ip: WORKER_IP, trusted: false });
    expect(edgeClientFrom(h, undefined)).toEqual({ ip: WORKER_IP, trusted: false });
    expect(edgeClientFrom({ "cf-connecting-ip": WORKER_IP }, PROOF).trusted).toBe(false);
  });

  it("a stranger's Worker with a spoofed X-Forwarded-For is limited by the connecting address", () => {
    const spoofed = { "cf-connecting-ip": WORKER_IP, "x-forwarded-for": "203.0.113.9" };
    expect(clientIpFrom(spoofed, PROOF)).toBe(WORKER_IP);
    expect(clientIpFrom(spoofed, undefined)).toBe(WORKER_IP);
  });

  it("our Worker, with the right proof, is limited by the forwarded visitor address", () => {
    expect(
      clientIpFrom(
        withProof({ "cf-connecting-ip": WORKER_IP, "x-forwarded-for": "203.0.113.9, 10.0.0.1" }),
        PROOF,
      ),
    ).toBe("203.0.113.9");
    expect(clientIpFrom(withProof({ "x-real-ip": " 192.0.2.7 " }), PROOF)).toBe("192.0.2.7");
    expect(
      clientIpFrom(
        { "x-academorix-edge-proof": [PROOF], "x-forwarded-for": ["198.51.100.4"] },
        PROOF,
      ),
    ).toBe("198.51.100.4");
  });

  it("a wrong or empty proof is untrusted", () => {
    const h = { "cf-connecting-ip": WORKER_IP, "x-forwarded-for": "203.0.113.9" };
    expect(
      clientIpFrom({ ...h, "x-academorix-edge-proof": "sentinel-wrong-never-printed" }, PROOF),
    ).toBe(WORKER_IP);
    expect(clientIpFrom({ ...h, "x-academorix-edge-proof": PROOF + "x" }, PROOF)).toBe(WORKER_IP);
    expect(clientIpFrom({ ...h, "x-academorix-edge-proof": "" }, PROOF)).toBe(WORKER_IP);
  });

  it("an unset secret means untrusted, even for a request that sends a proof", () => {
    const h = withProof({ "cf-connecting-ip": WORKER_IP, "x-forwarded-for": "203.0.113.9" });
    expect(clientIpFrom(h, undefined)).toBe(WORKER_IP);
    expect(clientIpFrom(h, "")).toBe(WORKER_IP);
    // under `encore test` the real secret is never readable, so the default is untrusted too
    expect(clientIpFrom(h)).toBe(WORKER_IP);
  });

  it("an expected proof shorter than 32 characters is read as unset (a placeholder is public)", () => {
    const h = (proof: string) => ({
      "cf-connecting-ip": WORKER_IP,
      "x-forwarded-for": "203.0.113.9",
      "x-academorix-edge-proof": proof,
    });
    for (const placeholder of ["changeme", "__unset__", "x".repeat(31)])
      expect(clientIpFrom(h(placeholder), placeholder)).toBe(WORKER_IP);
    // exactly 32 characters is accepted
    expect(clientIpFrom(h("a".repeat(32)), "a".repeat(32))).toBe("203.0.113.9");
  });

  it("the expected proof is trimmed like the received one (a trailing newline still matches)", () => {
    const h = {
      "cf-connecting-ip": WORKER_IP,
      "x-forwarded-for": "203.0.113.9",
      "x-academorix-edge-proof": PROOF,
    };
    expect(clientIpFrom(h, `${PROOF}\n`)).toBe("203.0.113.9");
    expect(clientIpFrom(h, `  ${PROOF} `)).toBe("203.0.113.9");
    // whitespace padding alone never reaches the minimum length
    expect(
      clientIpFrom({ ...h, "x-academorix-edge-proof": "short" }, `short${" ".repeat(40)}`),
    ).toBe(WORKER_IP);
  });

  it("a real connecting address wins over a forwarded one even with the proof", () => {
    expect(
      clientIpFrom(
        withProof({ "cf-connecting-ip": "196.51.100.8", "x-forwarded-for": "1.2.3.4" }),
        PROOF,
      ),
    ).toBe("196.51.100.8");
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
      retryAfter: 60,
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

describe("sliding rules (two-window check, ACA-2136)", () => {
  const SLIDING: RateLimitRule = { ...RULE, sliding: true };
  /** 40 s into the minute window T0 opens. */
  const MID = T0 + 40_000;
  /** The start of the window after MID's. */
  const BOUNDARY = MID + 20_000;

  it("at a window boundary the previous window weighs in whole (weight 1)", async () => {
    const { counter } = memoryCounter();
    for (let i = 0; i < 2; i++) await hit(counter, SLIDING, "b", BOUNDARY - 30_000);
    // count = current + 2 × (1 − 0 / 60 s): 1 + 2 = 3 fits, 2 + 2 = 4 does not.
    expect(slidingCount(1, 2, BOUNDARY, SLIDING.windowMs)).toBe(3);
    expect(await consume(counter, SLIDING, "b", BOUNDARY)).toEqual({
      allowed: true,
      retryAfter: 0,
    });
    expect(slidingCount(2, 2, BOUNDARY, SLIDING.windowMs)).toBe(4);
    // 2 + 2 × (1 − e / 60 s) ≤ 3 from e = 30 s.
    expect(await consume(counter, SLIDING, "b", BOUNDARY)).toEqual({
      allowed: false,
      retryAfter: 30,
    });
    // one millisecond earlier the same hits all fall in one window: fixed-rule behaviour
    const early = memoryCounter().counter;
    for (let i = 0; i < 2; i++) await hit(early, SLIDING, "b", BOUNDARY - 30_000);
    expect((await consume(early, SLIDING, "b", BOUNDARY - 1)).allowed).toBe(true);
    expect((await consume(early, SLIDING, "b", BOUNDARY - 1)).allowed).toBe(false);
  });

  it("40 s into a window the previous window weighs in a third", async () => {
    const { counter } = memoryCounter();
    for (let i = 0; i < SLIDING.max; i++) await hit(counter, SLIDING, "h", MID - SLIDING.windowMs);
    // count = current + 3 × (1 − 40 s / 60 s) = current + 1: two more hits fit, the third does not.
    expect(slidingCount(2, 3, MID, SLIDING.windowMs)).toBeCloseTo(3, 9);
    expect(slidingCount(3, 3, MID, SLIDING.windowMs)).toBeCloseTo(4, 9);
    for (let i = 0; i < 2; i++)
      expect(await consume(counter, SLIDING, "h", MID)).toEqual({ allowed: true, retryAfter: 0 });
    // Nothing fits before this window ends (20 s); then 2 × (1 − e / 60 s) + 1 ≤ 3 at e = 0.
    expect(await consume(counter, SLIDING, "h", MID)).toEqual({ allowed: false, retryAfter: 20 });
  });

  it("a fixed rule admits max again just after the boundary: the burst a sliding rule refuses", async () => {
    const { counter } = memoryCounter();
    for (let i = 0; i < RULE.max; i++) await hit(counter, RULE, "f", BOUNDARY - 1_000);
    for (let i = 0; i < RULE.max; i++)
      expect((await consume(counter, RULE, "f", BOUNDARY + 1_000)).allowed).toBe(true);
  });

  it("refuses the hit after max across the boundary, with the seconds until one fits", async () => {
    const { counter } = memoryCounter();
    for (let i = 0; i < SLIDING.max; i++)
      expect((await consume(counter, SLIDING, "s", BOUNDARY - 1_000)).allowed).toBe(true);
    // 3 × (1 − e / 60 s) + 1 ≤ 3 from e = 20 s: 19 s after this hit.
    expect(await consume(counter, SLIDING, "s", BOUNDARY + 1_000)).toEqual({
      allowed: false,
      retryAfter: 19,
    });
    await expect(hit(counter, SLIDING, "s", BOUNDARY + 19_999)).rejects.toMatchObject({
      code: "resource_exhausted",
    });
    expect((await consume(counter, SLIDING, "s", BOUNDARY + 20_000)).allowed).toBe(true);
  });

  it("counts admitted hits only: a refused hit is taken back off the counter", async () => {
    const { store, counter } = memoryCounter();
    for (let i = 0; i < SLIDING.max + 5; i++) await consume(counter, SLIDING, "r", T0);
    expect(store.get(Object.values(rateLimitKey(SLIDING, "r", T0)).join("/"))).toBe(SLIDING.max);
  });

  it("behaves like a fixed rule inside one window when the previous window was quiet", async () => {
    const { counter } = memoryCounter();
    for (let i = 0; i < SLIDING.max; i++)
      expect((await consume(counter, SLIDING, "q", MID)).allowed).toBe(true);
    // The 20 s left in this window, then 60 s / 3 = 20 s into the next.
    expect(await consume(counter, SLIDING, "q", MID)).toEqual({ allowed: false, retryAfter: 40 });
  });

  it("spent() weighs the previous window in too; a broken cache still fails open", async () => {
    const { counter } = memoryCounter();
    for (let i = 0; i < SLIDING.max; i++) await countMiss(counter, SLIDING, "m", BOUNDARY - 1_000);
    expect(await spent(counter, SLIDING, "m", BOUNDARY + 1_000)).toBe(true);
    expect(await spent(counter, RULE, "m", BOUNDARY + 1_000)).toBe(false);
    const broken = memoryCounter({ broken: true }).counter;
    for (let i = 0; i < SLIDING.max + 2; i++) await hit(broken, SLIDING, "m", T0);
    expect(await spent(broken, SLIDING, "m", T0)).toBe(false);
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

describe("takeAttempt (an atomic miss-only attempt, fails closed)", () => {
  it("one increment decides: a concurrent burst passes max times only, refused ones taken back", async () => {
    const { store, counter } = memoryCounter();
    const burst = await Promise.all(
      Array.from({ length: 12 }, () => takeAttempt(counter, RULE, "site", T0)),
    );
    expect(burst.filter((a) => a.allowed)).toHaveLength(RULE.max);
    expect([...store.values()]).toEqual([RULE.max]);
  });

  it("a refunded (right) attempt is no miss; the counter is the one spent reads", async () => {
    const { counter } = memoryCounter();
    const a = await takeAttempt(counter, RULE, "site", T0);
    await a.refund();
    expect(await spent(counter, RULE, "site", T0)).toBe(false);
    for (let i = 0; i < RULE.max; i++) await takeAttempt(counter, RULE, "site", T0);
    expect(await spent(counter, RULE, "site", T0)).toBe(true);
  });

  it("fails CLOSED when the cache is down (unlike consume)", async () => {
    const broken = memoryCounter({ broken: true }).counter;
    const a = await takeAttempt(broken, RULE, "site", T0);
    expect(a.allowed).toBe(false);
    expect(a.retryAfter).toBeGreaterThan(0);
  });
});

describe("takeNetworkAttempt (a per-address cap counted per network, fails closed)", () => {
  it("every address of one IPv6 /64 shares one allowance; another /64 has its own", async () => {
    const { store, counter } = memoryCounter();
    for (let i = 0; i < RULE.max; i++)
      expect((await takeNetworkAttempt(counter, RULE, `2001:db8:9:9::${i + 1}`, T0)).allowed).toBe(
        true,
      );
    expect((await takeNetworkAttempt(counter, RULE, "2001:db8:9:9:ffff::77", T0)).allowed).toBe(
      false,
    );
    // Counted under the network's key: the one `rateLimitKey` gives the /64, never an address.
    const net = rateLimitKey(RULE, "2001:db8:9:9::/64", T0);
    expect(store.get(`${net.bucket}/${net.key}/${net.window}`)).toBe(RULE.max);
    expect(store.size).toBe(1);
    expect((await takeNetworkAttempt(counter, RULE, "2001:db8:9:a::1", T0)).allowed).toBe(true);
  });

  it("an IPv4 address and its IPv4-mapped form count as one", async () => {
    const { counter } = memoryCounter();
    for (let i = 0; i < RULE.max; i++)
      await takeNetworkAttempt(counter, RULE, i % 2 ? "203.0.113.9" : "::ffff:203.0.113.9", T0);
    expect((await takeNetworkAttempt(counter, RULE, "::ffff:cb00:7109", T0)).allowed).toBe(false);
  });

  it("fails CLOSED when the cache is down", async () => {
    const broken = memoryCounter({ broken: true }).counter;
    const a = await takeNetworkAttempt(broken, RULE, "2001:db8:9:9::1", T0);
    expect(a.allowed).toBe(false);
    expect(a.retryAfter).toBeGreaterThan(0);
  });
});

/** A ServerResponse stand-in that records what a raw handler wrote. */
function fakeResponse() {
  const headers: Record<string, string> = {};
  const r = {
    statusCode: 200,
    body: "",
    headers,
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = String(value);
      return r;
    },
    end(body?: string) {
      r.body = body ?? "";
      return r;
    },
  };
  return r;
}

describe("429 + Retry-After (L.6)", () => {
  it("the limit error carries the seconds left in the window", async () => {
    const { counter } = memoryCounter();
    for (let i = 0; i < RULE.max; i++) await hit(counter, RULE, "y", T0);
    const err = await hit(counter, RULE, "y", T0).catch((e: unknown) => e);
    expect(retryAfterOf(err)).toBe(60); // T0 opens a window
    expect(secondsLeft(RULE, T0 + 40_000)).toBe(20);
  });

  it("typed endpoints: a limit error becomes 429 with Retry-After; others are rethrown", () => {
    const r = rateLimitedResponse(rateLimited(42));
    expect(r).not.toBeNull();
    const out = r!.__internalToResponse();
    expect(out.status).toBe(429);
    expect(out.extraHeaders).toMatchObject({ "Retry-After": "42" });
    expect(rateLimitedResponse(APIError.resourceExhausted("the board is too large"))).toBeNull();
    expect(rateLimitedResponse(APIError.notFound("x"))).toBeNull();
    expect(rateLimitedResponse(new Error("x"))).toBeNull();
  });

  it("raw endpoints: writeRateLimited answers 429, Retry-After and the stable JSON body", () => {
    const resp = fakeResponse();
    writeRateLimited(resp as unknown as ServerResponse, 7.2);
    expect(resp.statusCode).toBe(429);
    expect(resp.headers["retry-after"]).toBe("8");
    expect(JSON.parse(resp.body)).toEqual({
      code: "resource_exhausted",
      message: RATE_LIMITED,
      details: { fields: [{ field: "code", message: "rate_limited" }] },
    });
  });

  it("refusedRaw counts per client address and stops the handler over the limit", async () => {
    const { counter } = memoryCounter();
    const headers = { "cf-connecting-ip": "203.0.113.50" };
    for (let i = 0; i < RULE.max; i++)
      expect(await refusedRaw(counter, RULE, headers, fakeResponse() as never, T0)).toBe(false);
    const resp = fakeResponse();
    expect(await refusedRaw(counter, RULE, headers, resp as never, T0)).toBe(true);
    expect(resp.statusCode).toBe(429);
    expect(resp.headers["retry-after"]).toBe("60");
    // another network is its own bucket
    const other = { "cf-connecting-ip": "203.0.113.51" };
    expect(await refusedRaw(counter, RULE, other, fakeResponse() as never, T0)).toBe(false);
  });
});

describe("Worker egress bucket (interim while EdgeWorkerSharedSecret is unset)", () => {
  const WORKER_IP = "2a06:98c0:3600::103";
  const run = async (counter: IntKeyspace<RateLimitKey>, value: string, n: number) => {
    let last = true;
    for (let i = 0; i < n; i++) last = (await consume(counter, RULE, value, T0)).allowed;
    return last;
  };

  it("the shared Worker address gets the higher allowance, then is still capped", async () => {
    const { counter } = memoryCounter();
    expect(await run(counter, WORKER_IP, RULE.max * WORKER_EGRESS_FACTOR)).toBe(true);
    expect((await consume(counter, RULE, WORKER_IP, T0)).allowed).toBe(false);
  });

  it("a visitor address keeps the normal allowance, and so does a tenant-prefixed one", async () => {
    const { counter } = memoryCounter();
    expect(await run(counter, "203.0.113.7", RULE.max)).toBe(true);
    expect((await consume(counter, RULE, "203.0.113.7", T0)).allowed).toBe(false);
    expect(await run(counter, `ten_x:${WORKER_IP}`, RULE.max * WORKER_EGRESS_FACTOR)).toBe(true);
    expect((await consume(counter, RULE, `ten_x:${WORKER_IP}`, T0)).allowed).toBe(false);
    expect(await run(counter, "email:someone@example.com", RULE.max)).toBe(true);
    expect((await consume(counter, RULE, "email:someone@example.com", T0)).allowed).toBe(false);
  });

  it("an unproven Worker request lands in that bucket; a valid proof uses the visitor's own", async () => {
    const { counter } = memoryCounter();
    const forged = { "cf-connecting-ip": WORKER_IP, "x-forwarded-for": "203.0.113.9" };
    expect(clientIpFrom(forged, undefined)).toBe(WORKER_IP);
    const right = "sentinel-edge-proof-right-0a1b2c3d4e5f-never-printed";
    expect(clientIpFrom({ ...forged, "x-academorix-edge-proof": "wrong" }, right)).toBe(WORKER_IP);
    expect(clientIpFrom({ ...forged, "x-academorix-edge-proof": right }, right)).toBe(
      "203.0.113.9",
    );
    // the visitor behind a proven Worker is limited at the normal allowance
    expect(await run(counter, "203.0.113.9", RULE.max)).toBe(true);
    expect((await consume(counter, RULE, "203.0.113.9", T0)).allowed).toBe(false);
  });

  it("Better Auth's `<address>|<path>` counter key gets the interim allowance too (E2)", async () => {
    const { counter } = memoryCounter();
    const key = `${WORKER_IP}|/sign-in/email`;
    expect(await run(counter, key, RULE.max * WORKER_EGRESS_FACTOR)).toBe(true);
    expect((await consume(counter, RULE, key, T0)).allowed).toBe(false);
  });

  it("the address is matched whole, in any IPv6 spelling, never by suffix (E4)", async () => {
    const { counter } = memoryCounter();
    const spelled = "2A06:98C0:3600:0:0:0:0:0103";
    expect(await run(counter, spelled, RULE.max * WORKER_EGRESS_FACTOR)).toBe(true);
    expect((await consume(counter, RULE, spelled, T0)).allowed).toBe(false);
    for (const borrowed of [
      `x${WORKER_IP}`,
      `1${WORKER_IP}`,
      `evil:${WORKER_IP}0`,
      `a|${WORKER_IP}`,
    ]) {
      expect(await run(counter, borrowed, RULE.max)).toBe(true);
      expect((await consume(counter, RULE, borrowed, T0)).allowed).toBe(false);
    }
  });

  it("a valid proof secret ends the interim: the egress address gets the normal allowance (E3)", async () => {
    const { counter } = memoryCounter();
    registerEdgeProof(() => "sentinel-edge-proof-e3-0a1b2c3d4e5f6a7b-never-printed");
    try {
      expect(await run(counter, WORKER_IP, RULE.max)).toBe(true);
      expect((await consume(counter, RULE, WORKER_IP, T0)).allowed).toBe(false);
    } finally {
      registerEdgeProof(() => undefined);
    }
    // a placeholder secret is "unset", so the interim allowance stays
    registerEdgeProof(() => "changeme");
    try {
      const fresh = memoryCounter().counter;
      expect(await run(fresh, WORKER_IP, RULE.max * WORKER_EGRESS_FACTOR)).toBe(true);
    } finally {
      registerEdgeProof(() => undefined);
    }
  });

  it("spent() reads the same scaled allowance", async () => {
    const { counter } = memoryCounter();
    await run(counter, WORKER_IP, RULE.max);
    expect(await spent(counter, RULE, WORKER_IP, T0)).toBe(false);
    await run(counter, WORKER_IP, RULE.max * WORKER_EGRESS_FACTOR - RULE.max);
    expect(await spent(counter, RULE, WORKER_IP, T0)).toBe(true);
  });
});

describe("limitNetworkOf", () => {
  it("IPv4 stays as it is, and an IPv4-mapped IPv6 address is the IPv4 address it wraps", () => {
    expect(limitNetworkOf("203.0.113.9")).toBe("203.0.113.9");
    expect(limitNetworkOf("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(limitNetworkOf("::FFFF:cb00:7109")).toBe("203.0.113.9");
    expect(limitNetworkOf("0:0:0:0:0:ffff:cb00:7109")).toBe("203.0.113.9");
  });

  it("an IPv6 address is its /64: rotating inside it is one network, another /64 is another", () => {
    const a = limitNetworkOf("2001:db8:1:2:aaaa:bbbb:cccc:dddd");
    expect(a).toBe("2001:db8:1:2::/64");
    expect(limitNetworkOf("2001:DB8:1:2::1")).toBe(a);
    expect(limitNetworkOf("2001:db8:1:2:ffff:ffff:ffff:ffff")).toBe(a);
    expect(limitNetworkOf("2001:db8:1:3::1")).not.toBe(a);
  });

  it("the Workers' egress address stays whole (its allowance rule compares it whole); junk is returned as given", () => {
    expect(limitNetworkOf("2a06:98c0:3600::103")).toBe("2a06:98c0:3600:0:0:0:0:103");
    expect(limitNetworkOf("unknown")).toBe("unknown");
    expect(limitNetworkOf("not an address")).toBe("not an address");
  });
});
