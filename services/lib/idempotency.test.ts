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
});
