import { describe, expect, it } from "vitest";

import { DEMO_RPC_LIMIT, mapLimit } from "../map-limit";

/*
 * The bounded-concurrency helper behind the demo-world seed's fan-outs (owner 2026-10-18: at
 * most 4 internal RPCs in flight — the unbounded burst restarted the staging App Run instance
 * mid-seed). Pure and in-memory: no database, no RPC. Written for ci-box (the wave directive:
 * tests are written, not run locally).
 */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("mapLimit", () => {
  it("never has more than `limit` calls in flight", async () => {
    let inFlight = 0;
    let peak = 0;
    const items = Array.from({ length: 23 }, (_, i) => i);
    const out = await mapLimit(items, 4, async (n) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await sleep(5);
      inFlight--;
      return n * 2;
    });
    expect(peak).toBe(4);
    expect(out).toEqual(items.map((n) => n * 2));
  });

  it("keeps the input order even when calls finish out of order", async () => {
    const items = Array.from({ length: 10 }, (_, i) => i);
    const out = await mapLimit(items, 3, async (n) => {
      await sleep(n % 3 === 0 ? 15 : 1); // earlier items finish last
      return n;
    });
    expect(out).toEqual(items);
  });

  it("is serial with limit 1 and a no-op on an empty list", async () => {
    let inFlight = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3], 1, async (n) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await sleep(2);
      inFlight--;
      return n;
    });
    expect(peak).toBe(1);
    expect(out).toEqual([1, 2, 3]);
    expect(await mapLimit([], 4, async () => 1)).toEqual([]);
  });

  it("starts fewer workers than the limit when the list is shorter", async () => {
    let peak = 0;
    let inFlight = 0;
    await mapLimit([1, 2], 10, async (n) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await sleep(3);
      inFlight--;
      return n;
    });
    expect(peak).toBe(2);
  });

  it("the first rejection propagates and no new work starts after it", async () => {
    const started: number[] = [];
    const boom = new Error("rpc unavailable");
    await expect(
      mapLimit(
        Array.from({ length: 12 }, (_, i) => i),
        3,
        async (n) => {
          started.push(n);
          await sleep(n === 1 ? 1 : 20);
          if (n === 1) throw boom;
          return n;
        },
      ),
    ).rejects.toBe(boom);
    // The failure was item 1, early in the run: most of the list never started.
    expect(started.length).toBeLessThan(12);
    expect(started).toContain(1);
  });

  it("refuses a nonsense limit before starting any work", async () => {
    let calls = 0;
    await expect(
      mapLimit([1], 0, async (n) => {
        calls++;
        return n;
      }),
    ).rejects.toThrow(/positive integer/);
    await expect(mapLimit([1], 1.5, async (n) => n)).rejects.toThrow(/positive integer/);
    expect(calls).toBe(0);
  });

  it("the demo seed cap is 2 (the 512 MiB production instance)", () => {
    expect(DEMO_RPC_LIMIT).toBe(2);
  });
});
