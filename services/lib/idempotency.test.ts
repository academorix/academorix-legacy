import { describe, expect, it } from "vitest";

import { forgetLocalIdempotency, idempotent } from "./idempotency";

/** A cache that lost every entry (allkeys-lru eviction, or a blip). */
const lossy = () =>
  ({
    get: async () => undefined,
    set: async () => undefined,
  }) as never;

describe("idempotent", () => {
  it("replays a write from the in-process copy when the cache lost the entry", async () => {
    const store = lossy();
    let runs = 0;
    const call = () =>
      idempotent(store, { tenant: "t", op: "op", key: "key-0001" }, async () => ({ n: ++runs }));
    expect(await call()).toEqual({ n: 1 });
    expect(await call()).toEqual({ n: 1 });
    expect(runs).toBe(1);
    forgetLocalIdempotency(store);
    expect(await call()).toEqual({ n: 2 });
  });

  it("keeps keyspaces, tenants and operations apart", async () => {
    const a = lossy();
    const b = lossy();
    let runs = 0;
    const run = async () => ++runs;
    await idempotent(a, { tenant: "t", op: "op", key: "key-0002" }, run);
    await idempotent(b, { tenant: "t", op: "op", key: "key-0002" }, run);
    await idempotent(a, { tenant: "u", op: "op", key: "key-0002" }, run);
    await idempotent(a, { tenant: "t", op: "op2", key: "key-0002" }, run);
    expect(runs).toBe(4);
  });

  it("runs a parallel duplicate once; the second gets the first answer (CXF-009)", async () => {
    const store = lossy();
    let runs = 0;
    const call = () =>
      idempotent(store, { tenant: "t", op: "op", key: "key-0003" }, async () => {
        await new Promise((r) => setTimeout(r, 20));
        return { n: ++runs };
      });
    const [a, b] = await Promise.all([call(), call()]);
    expect(a).toEqual({ n: 1 });
    expect(b).toEqual({ n: 1 });
    expect(runs).toBe(1);
  });

  it("refuses a key another caller or another body already used (CXF-009)", async () => {
    const store = {
      get: async () => ({ body: "1", caller: "usr_other", hash: "" }),
      set: async () => undefined,
    } as never;
    await expect(
      idempotent(store, { tenant: "t", op: "op", key: "key-0004" }, async () => 2),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("tells a duplicate running on another instance to retry", async () => {
    const store = {
      get: async () => ({ body: "", pending: true }),
      set: async () => undefined,
    } as never;
    await expect(
      idempotent(store, { tenant: "t", op: "op", key: "key-0005" }, async () => 2),
    ).rejects.toMatchObject({ code: "unavailable" });
  });
});
