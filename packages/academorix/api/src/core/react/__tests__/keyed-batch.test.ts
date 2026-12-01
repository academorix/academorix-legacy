import { describe, expect, it } from "vitest";

import { createKeyedBatcher } from "../keyed-batch";

/** A manual clock: `tick()` runs whatever is scheduled. */
function manualTimers() {
  let jobs: { run: () => void; cancelled: boolean }[] = [];
  return {
    schedule: (run: () => void) => {
      const job = { run, cancelled: false };
      jobs.push(job);
      return () => {
        job.cancelled = true;
      };
    },
    tick() {
      const due = jobs;
      jobs = [];
      for (const j of due) if (!j.cancelled) j.run();
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("createKeyedBatcher", () => {
  it("keys loaded within one window make one call; each caller gets its own answer", async () => {
    const t = manualTimers();
    const calls: string[][] = [];
    const b = createKeyedBatcher<string, number>({
      schedule: t.schedule,
      fetch: async (keys) => {
        calls.push(keys);
        return new Map(keys.filter((k) => k !== "none").map((k) => [k, k.length]));
      },
    });
    const a = b.load("a");
    const bb = b.load("bb");
    const again = b.load("a");
    const none = b.load("none");
    t.tick();
    expect(await Promise.all([a, bb, again, none])).toEqual([1, 2, 1, undefined]);
    expect(calls).toEqual([["a", "bb", "none"]]);
  });

  it("a batch already sent is never joined: a later key starts the next batch", async () => {
    const t = manualTimers();
    const calls: string[][] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const b = createKeyedBatcher<string, string>({
      schedule: t.schedule,
      fetch: async (keys) => {
        calls.push(keys);
        await gate;
        return new Map(keys.map((k) => [k, k.toUpperCase()]));
      },
    });
    const first = b.load("x");
    t.tick();
    const late = b.load("x");
    t.tick();
    release();
    expect(await Promise.all([first, late])).toEqual(["X", "X"]);
    expect(calls).toEqual([["x"], ["x"]]);
  });

  it("sends at once when the batch is full, and the rest go in the next one", async () => {
    const t = manualTimers();
    const calls: number[][] = [];
    const b = createKeyedBatcher<number, number>({
      max: 3,
      schedule: t.schedule,
      fetch: async (keys) => {
        calls.push(keys);
        return new Map(keys.map((k) => [k, k * 10]));
      },
    });
    const out = [1, 2, 3, 4].map((k) => b.load(k));
    await flush();
    expect(calls).toEqual([[1, 2, 3]]);
    t.tick();
    expect(await Promise.all(out)).toEqual([10, 20, 30, 40]);
    expect(calls).toEqual([[1, 2, 3], [4]]);
  });

  it("a failed call rejects every caller of that batch, and only that batch", async () => {
    const t = manualTimers();
    let fail = true;
    const b = createKeyedBatcher<string, string>({
      schedule: t.schedule,
      fetch: async (keys) => {
        if (fail) throw new Error("offline");
        return new Map(keys.map((k) => [k, "ok"]));
      },
    });
    const one = b.load("a");
    const two = b.load("b");
    t.tick();
    await expect(one).rejects.toThrow("offline");
    await expect(two).rejects.toThrow("offline");
    fail = false;
    const three = b.load("a");
    t.tick();
    expect(await three).toBe("ok");
  });

  it("waits on a real timer by default", async () => {
    const calls: string[][] = [];
    const b = createKeyedBatcher<string, string>({
      waitMs: 1,
      fetch: async (keys) => {
        calls.push(keys);
        return new Map(keys.map((k) => [k, k]));
      },
    });
    expect(await Promise.all([b.load("p"), b.load("q")])).toEqual(["p", "q"]);
    expect(calls).toEqual([["p", "q"]]);
  });
});
