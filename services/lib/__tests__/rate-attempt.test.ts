import { describe, expect, it } from "vitest";

import { attemptOnce, type AttemptStore } from "../rate-attempt";
import type { WindowRule } from "../rate-window";

/*
 * The atomic attempt of a miss-only limit (a site's password form), without Encore: one increment
 * decides, so a burst of concurrent attempts can never all pass; a refused attempt is taken back;
 * a right one is refunded; a store that errors refuses (fails closed).
 */

const RULE: WindowRule = { max: 3, windowMs: 60_000 };
const NOW = 1_700_000_040_000;

/** An in-memory store whose every call yields first, so concurrent attempts interleave. */
function memory(opts: { broken?: "increment" | "get" | "decrement" } = {}) {
  const counts = new Map<string, number>();
  const tick = () => new Promise<void>((r) => setTimeout(r, 0));
  const store: AttemptStore<string> = {
    async increment(key, delta = 1) {
      await tick();
      if (opts.broken === "increment") throw new Error("cache down");
      const n = (counts.get(key) ?? 0) + delta;
      counts.set(key, n);
      return n;
    },
    async decrement(key, delta = 1) {
      await tick();
      if (opts.broken === "decrement") throw new Error("cache down");
      const n = (counts.get(key) ?? 0) - delta;
      counts.set(key, n);
      return n;
    },
    async get(key) {
      await tick();
      if (opts.broken === "get") throw new Error("cache down");
      return counts.get(key);
    },
  };
  return { counts, store };
}

describe("attemptOnce", () => {
  it("lets exactly max of a concurrent burst through (one increment decides, no read-then-write)", async () => {
    const { counts, store } = memory();
    const burst = await Promise.all(
      Array.from({ length: 20 }, () => attemptOnce(store, RULE, "k", null, NOW)),
    );
    expect(burst.filter((a) => a.allowed)).toHaveLength(RULE.max);
    // Every refused attempt was taken back off: the count is the admitted attempts only.
    expect(counts.get("k")).toBe(RULE.max);
  });

  it("a read-then-write limiter would have let the whole burst through (why the attempt is atomic)", async () => {
    const { store } = memory();
    const readThenWrite = async () => {
      const seen = (await store.get("old")) ?? 0;
      if (seen >= RULE.max) return false;
      await store.increment("old", 1);
      return true;
    };
    const burst = await Promise.all(Array.from({ length: 20 }, readThenWrite));
    expect(burst.filter(Boolean).length).toBeGreaterThan(RULE.max);
  });

  it("refuses over the allowance with the seconds to the window's end, and keeps refusing", async () => {
    const { store } = memory();
    for (let i = 0; i < RULE.max; i++)
      expect((await attemptOnce(store, RULE, "k", null, NOW)).allowed).toBe(true);
    const over = await attemptOnce(store, RULE, "k", null, NOW);
    expect(over).toMatchObject({ allowed: false, retryAfter: 60 });
    expect((await attemptOnce(store, RULE, "k", null, NOW + 30_000)).retryAfter).toBe(30);
  });

  it("a refunded attempt (a right password) leaves no miss behind, and refunds once only", async () => {
    const { counts, store } = memory();
    const a = await attemptOnce(store, RULE, "k", null, NOW);
    await a.refund();
    await a.refund();
    expect(counts.get("k")).toBe(0);
    for (let i = 0; i < RULE.max; i++)
      expect((await attemptOnce(store, RULE, "k", null, NOW)).allowed).toBe(true);
  });

  it("fails closed: a store that can't count refuses, and says so", async () => {
    const heard: unknown[] = [];
    const { store } = memory({ broken: "increment" });
    const a = await attemptOnce(store, RULE, "k", null, NOW, (e) => heard.push(e));
    expect(a.allowed).toBe(false);
    expect(a.retryAfter).toBeGreaterThan(0);
    expect(heard).toHaveLength(1);
  });

  it("fails closed when a sliding rule can't read the previous window, and takes its hit back", async () => {
    const { counts, store } = memory({ broken: "get" });
    const a = await attemptOnce(store, { ...RULE, sliding: true }, "k", "k-prev", NOW);
    expect(a.allowed).toBe(false);
    expect(counts.get("k")).toBe(0);
  });

  it("a sliding rule weighs the previous window in", async () => {
    const { counts, store } = memory();
    counts.set("k-prev", RULE.max);
    // At the window's start the previous window still weighs fully: no room.
    const a = await attemptOnce(store, { ...RULE, sliding: true }, "k", "k-prev", NOW);
    expect(a.allowed).toBe(false);
  });

  it("a refund the store can't make never throws", async () => {
    const { store } = memory({ broken: "decrement" });
    const a = await attemptOnce(store, RULE, "k", null, NOW);
    expect(a.allowed).toBe(true);
    await expect(a.refund()).resolves.toBeUndefined();
  });
});
