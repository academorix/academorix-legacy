import { describe, expect, it } from "vitest";

import {
  AI_LIMIT_DEFAULTS,
  aiLimitKey,
  limitsFor,
  takeAiCall,
  type AiLimitCall,
  type AiLimitKey,
  type AiLimitStore,
  type AiLimitWindow,
} from "../../modules/ai_consent/functions/policy/limits-rule";

/*
 * ACA-2746 load tests (pure: the limiter's own maths under heavy, concurrent traffic on an atomic
 * in-memory store standing in for the cache). Each counter is one atomic increment, so however
 * many calls race, exactly the allowance is admitted, refused calls cost nothing, one academy or
 * one grant spending its allowance never touches another, and a store that answers slowly or
 * fails never lets more through.
 */

/** An atomic store: every increment answers the count it made, whatever runs alongside it. */
function atomicStore(opts: { jitter?: boolean } = {}) {
  const m = new Map<string, number>();
  const id = (k: AiLimitKey, w: AiLimitWindow) => `${w}|${k.bucket}|${k.key}|${k.window}`;
  let tick = 0;
  // A deterministic pause of 0–3 microtasks, so racing calls interleave between their increments.
  const settle = async () => {
    if (!opts.jitter) return;
    tick = (tick * 1103515245 + 12345) % 2147483648;
    for (let i = 0; i < tick % 4; i++) await Promise.resolve();
  };
  const store: AiLimitStore = {
    increment: async (k, w) => {
      await settle();
      const n = (m.get(id(k, w)) ?? 0) + 1;
      m.set(id(k, w), n);
      await settle();
      return n;
    },
    decrement: async (k, w) => {
      await settle();
      m.set(id(k, w), (m.get(id(k, w)) ?? 0) - 1);
    },
  };
  return { store, value: (k: AiLimitKey, w: AiLimitWindow) => m.get(id(k, w)) ?? 0 };
}

const T0 = Date.UTC(2026, 10, 30, 10, 0, 0);
const grant = (id: string): AiLimitCall => ({
  subject: "grant",
  id,
  limits: limitsFor("grant", null),
});
const link = (id: string): AiLimitCall => ({
  subject: "link",
  id,
  limits: limitsFor("link", null),
});
const academy = (id: string): AiLimitCall => ({
  subject: "academy",
  id,
  limits: AI_LIMIT_DEFAULTS.academy,
});
const client = (id: string): AiLimitCall => ({
  subject: "client",
  id,
  limits: AI_LIMIT_DEFAULTS.client,
});

const admitted = (vs: { ok: boolean }[]) => vs.filter((v) => v.ok).length;

describe("load: one grant", () => {
  it("5,000 racing calls in one minute admit exactly 60 and count exactly 60", async () => {
    const { store, value } = atomicStore({ jitter: true });
    const vs = await Promise.all(
      Array.from({ length: 5000 }, () => takeAiCall(store, [grant("g"), academy("a")], T0 + 1_000)),
    );
    expect(admitted(vs)).toBe(60);
    // Every refusal is the minute: the burst never makes the day look spent.
    expect(vs.filter((v) => !v.ok && v.reason === "per_minute")).toHaveLength(4940);
    expect(value(aiLimitKey(grant("g"), "minute", T0), "minute")).toBe(60);
    expect(value(aiLimitKey(grant("g"), "day", T0), "day")).toBe(60);
    // The academy counted only the 60 admitted calls.
    expect(value(aiLimitKey(academy("a"), "minute", T0), "minute")).toBe(60);
  });

  it("a whole day of bursts (100 calls each minute) admits exactly 2,000", async () => {
    const { store } = atomicStore();
    let ok = 0;
    for (let minute = 0; minute < 24 * 60; minute += 1) {
      const now = T0 - 10 * 3_600_000 + minute * 60_000; // from 00:00 UTC
      const vs = await Promise.all(
        Array.from({ length: 100 }, () => takeAiCall(store, [grant("g")], now)),
      );
      ok += admitted(vs);
      // Never more than 60 in any minute.
      expect(admitted(vs)).toBeLessThanOrEqual(60);
    }
    expect(ok).toBe(2000);
  });

  it("a client that keeps retrying a refused minute gets its full allowance back next minute", async () => {
    const { store } = atomicStore();
    await Promise.all(Array.from({ length: 1000 }, () => takeAiCall(store, [grant("g")], T0)));
    const next = await Promise.all(
      Array.from({ length: 1000 }, () => takeAiCall(store, [grant("g")], T0 + 60_000)),
    );
    expect(admitted(next)).toBe(60);
  });
});

describe("load: many grants and links in one academy", () => {
  it("the academy's 600 a minute holds across 50 grants and 50 links racing (20 calls each)", async () => {
    const { store, value } = atomicStore({ jitter: true });
    const calls = Array.from({ length: 100 }, (_, i) =>
      Array.from({ length: 20 }, () =>
        takeAiCall(store, [i < 50 ? grant(`g${i}`) : link(`l${i}`), academy("a")], T0),
      ),
    ).flat();
    const vs = await Promise.all(calls);
    // 100 subjects × 20 calls = 2,000 asked, each subject under its 60, so only the academy binds.
    expect(admitted(vs)).toBe(600);
    expect(vs.filter((v) => !v.ok && v.subject === "academy")).toHaveLength(1400);
    expect(value(aiLimitKey(academy("a"), "minute", T0), "minute")).toBe(600);
    // Refused calls gave their grant and link counts back: every subject holds what it was admitted.
    let held = 0;
    for (let i = 0; i < 100; i++) {
      const s = i < 50 ? grant(`g${i}`) : link(`l${i}`);
      held += value(aiLimitKey(s, "minute", T0), "minute");
    }
    expect(held).toBe(600);
  });
});

describe("load: tenant isolation", () => {
  it("academy A spending its allowance leaves academy B's untouched", async () => {
    const { store } = atomicStore({ jitter: true });
    const a = await Promise.all(
      Array.from({ length: 3000 }, (_, i) =>
        takeAiCall(store, [grant(`A:g${i % 20}`), academy("A")], T0),
      ),
    );
    expect(admitted(a)).toBe(600);
    const b = await Promise.all(
      Array.from({ length: 60 }, () => takeAiCall(store, [grant("B:g0"), academy("B")], T0)),
    );
    expect(admitted(b)).toBe(60);
  });

  it("the same grant id in two academies has two allowances (the caller scopes the id)", async () => {
    const { store } = atomicStore();
    const inA = await Promise.all(
      Array.from({ length: 100 }, () => takeAiCall(store, [grant("A:same"), academy("A")], T0)),
    );
    const inB = await Promise.all(
      Array.from({ length: 100 }, () => takeAiCall(store, [grant("B:same"), academy("B")], T0)),
    );
    expect(admitted(inA)).toBe(60);
    expect(admitted(inB)).toBe(60);
  });
});

describe("load: one client across academies", () => {
  it("the client's 3,000 a minute holds across 100 academies (each under its own allowance)", async () => {
    const { store } = atomicStore({ jitter: true });
    const calls = Array.from({ length: 100 }, (_, t) =>
      Array.from({ length: 40 }, (__, g) =>
        takeAiCall(store, [grant(`${t}:g${g}`), academy(`${t}`), client("bad-app")], T0),
      ),
    ).flat();
    const vs = await Promise.all(calls);
    expect(admitted(vs)).toBe(3000);
    expect(vs.filter((v) => !v.ok && v.subject === "client")).toHaveLength(1000);
    // Another app in the same academies is not touched by bad-app's spending.
    const other = await takeAiCall(store, [grant("0:other"), academy("0"), client("good-app")], T0);
    expect(other.ok).toBe(true);
  });
});

describe("load: the store failing", () => {
  it("under racing calls with a store that fails one increment in seven, nothing extra is admitted", async () => {
    const { store, value } = atomicStore({ jitter: true });
    let n = 0;
    const failing: AiLimitStore = {
      increment: async (k, w) => {
        n++;
        if (n % 7 === 0) throw new Error("cache down");
        return store.increment(k, w);
      },
      decrement: store.decrement,
    };
    const vs = await Promise.all(
      Array.from({ length: 1000 }, () => takeAiCall(failing, [grant("g"), academy("a")], T0)),
    );
    expect(admitted(vs)).toBeLessThanOrEqual(60);
    expect(vs.some((v) => !v.ok && v.reason === "unavailable")).toBe(true);
    expect(value(aiLimitKey(grant("g"), "minute", T0), "minute")).toBe(admitted(vs));
  });
});
