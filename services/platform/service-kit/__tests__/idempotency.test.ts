import { describe, expect, it } from "vitest";

import { forgetLocalIdempotency, idempotencyActor, idempotent } from "../idempotency";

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
      idempotent(store, { tenant: "t", actor: "usr_a", op: "op", key: "key-0001" }, async () => ({
        n: ++runs,
      }));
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
    await idempotent(a, { tenant: "t", actor: "usr_a", op: "op", key: "key-0002" }, run);
    await idempotent(b, { tenant: "t", actor: "usr_a", op: "op", key: "key-0002" }, run);
    await idempotent(a, { tenant: "u", actor: "usr_a", op: "op", key: "key-0002" }, run);
    await idempotent(a, { tenant: "t", actor: "usr_a", op: "op2", key: "key-0002" }, run);
    expect(runs).toBe(4);
  });

  /** A cache that really stores, so a record can be planted and read back. */
  const memory = () => {
    const m = new Map<string, unknown>();
    const id = (k: object) => JSON.stringify(k);
    return {
      m,
      store: {
        get: async (k: object) => m.get(id(k)),
        set: async (k: object, v: unknown) => void m.set(id(k), v),
      } as never,
    };
  };

  it("never gives one member's stored answer to another member who reuses the key", async () => {
    const { store } = memory();
    const scope = (actor: string) => ({ tenant: "t", actor, op: "op", key: "key-0003" });
    let runs = 0;
    const run = async () => ({ n: ++runs });
    expect(await idempotent(store, scope("usr_a"), async () => ({ secret: "for a" }))).toEqual({
      secret: "for a",
    });
    // B runs their own write (or would be refused by their own check): never A's body.
    expect(await idempotent(store, scope("usr_b"), run)).toEqual({ n: 1 });
    expect(runs).toBe(1);
    // Each still replays their own.
    expect(await idempotent(store, scope("usr_b"), run)).toEqual({ n: 1 });
    expect(await idempotent(store, scope("usr_a"), run)).toEqual({ secret: "for a" });
    expect(runs).toBe(1);
  });

  it("refuses the second member when their own check fails, even with the first one's key", async () => {
    const { store } = memory();
    const scope = (actor: string) => ({ tenant: "t", actor, op: "op", key: "key-0004" });
    await idempotent(store, scope("usr_a"), async () => ({ ok: true }));
    await expect(
      idempotent(store, scope("usr_b"), async () => {
        throw new Error("not allowed");
      }),
    ).rejects.toThrow("not allowed");
  });

  it("replays the same member's stored body without running twice", async () => {
    const { store } = memory();
    const scope = { tenant: "t", actor: "usr_a", op: "op", key: "key-0005" };
    let runs = 0;
    const call = () => idempotent(store, scope, async () => ({ n: ++runs }));
    expect(await call()).toEqual({ n: 1 });
    forgetLocalIdempotency(store);
    expect(await call()).toEqual({ n: 1 });
    expect(runs).toBe(1);
  });

  it('still replays a system call with actor "-"', async () => {
    const { store } = memory();
    const scope = { tenant: null, actor: "-", op: "op", key: "key-0006" };
    let runs = 0;
    const call = () => idempotent(store, scope, async () => ++runs);
    expect(await call()).toBe(1);
    forgetLocalIdempotency(store);
    expect(await call()).toBe(1);
    expect(runs).toBe(1);
  });

  it("does not match a record written before actors existed", async () => {
    const { m, store } = memory();
    // The old key was (tenant, op, the raw client key) and the record had only a body.
    m.set(JSON.stringify({ tenant: "t", op: "op", key: "key-0007" }), { body: '"old"' });
    let runs = 0;
    const out = await idempotent(
      store,
      { tenant: "t", actor: "usr_a", op: "op", key: "key-0007" },
      async () => `new ${++runs}`,
    );
    expect(out).toBe("new 1");
    // A record under the new key that lacks the actor (an older shape) is ignored too.
    forgetLocalIdempotency(store);
    for (const [k, v] of m)
      if (!k.includes('"key":"key-0007"')) m.set(k, { body: (v as { body: string }).body });
    expect(
      await idempotent(
        store,
        { tenant: "t", actor: "usr_a", op: "op", key: "key-0007" },
        async () => `new ${++runs}`,
      ),
    ).toBe("new 2");
  });

  it("derives a distinct actor for a member, their API key and a support session", () => {
    const own = idempotencyActor({ userID: "usr_a", method: "bearer" });
    const key = idempotencyActor({ userID: "usr_a", method: "api_key" });
    const support = idempotencyActor({
      userID: "usr_a",
      method: "bearer",
      actingFor: {
        operatorUserID: "usr_op",
        operatorName: "Op",
        grantID: "sag_1",
        grantScope: "academy",
        sessionID: "ims_1",
        special: false,
        expiresAt: "2030-01-01T00:00:00Z",
      },
    });
    expect(new Set([own, key, support]).size).toBe(3);
    expect(own).toBe("usr_a");
  });
});
