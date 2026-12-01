import { describe, expect, it } from "vitest";

import {
  ACADEMY_CAUSES,
  EVERY_ACADEMY,
  issuedAtOf,
  issuedBefore,
  NO_STAMPS,
  REVOCATION_CAUSES,
  REVOCATION_TTL_MS,
  STALE_MAX_MS,
  RevocationCache,
  revokedEverywhere,
  revokedInAcademy,
  stampsFromRows,
  type RevocationStamps,
} from "../actions/token-revocation-rule";

/*
 * ACA-2919 (and ACA-2773): the revoked-before rule and its short-lived cache, without the runtime.
 * The Encore half (the table, the authHandler, the writers) is token-revocation.test.ts, written
 * and run on the test track.
 */

const T = 1_800_000_000_000;
const TENANT_A = "0190a6f0-0000-7000-8000-00000000000a";
const TENANT_B = "0190a6f0-0000-7000-8000-00000000000b";

const stamps = (all: number | null, tenants: [string, number][] = []): RevocationStamps => ({
  all,
  tenants: new Map(tenants),
});

describe("a token issued before the revoke-before stamp is refused", () => {
  it("issued before: refused; issued at or after: kept", () => {
    expect(revokedEverywhere(stamps(T), T - 1)).toBe(true);
    expect(revokedEverywhere(stamps(T), T - 60_000)).toBe(true);
    expect(revokedEverywhere(stamps(T), T)).toBe(false);
    expect(revokedEverywhere(stamps(T), T + 1)).toBe(false);
  });

  it("no stamp: nothing is refused, whatever the issue time", () => {
    expect(revokedEverywhere(NO_STAMPS, T)).toBe(false);
    expect(revokedEverywhere(NO_STAMPS, null)).toBe(false);
    expect(revokedInAcademy(NO_STAMPS, null, TENANT_A)).toBe(false);
  });

  it("an unknown issue time under a stamp is refused (fails closed)", () => {
    expect(issuedBefore(T, null)).toBe(true);
    expect(issuedBefore(T, Number.NaN)).toBe(true);
    expect(revokedInAcademy(stamps(null, [[TENANT_A, T]]), null, TENANT_A)).toBe(true);
  });

  it("a JWT's iat is whole seconds: one minted in the stamp's second reads as before it", () => {
    const stamp = T + 400;
    expect(issuedAtOf({ iatSeconds: T / 1000 })).toBe(T);
    expect(revokedEverywhere(stamps(stamp), issuedAtOf({ iatSeconds: T / 1000 }))).toBe(true);
    expect(revokedEverywhere(stamps(stamp), issuedAtOf({ iatSeconds: T / 1000 + 1 }))).toBe(false);
  });

  it("a session's or key's creation time is its issue time", () => {
    expect(issuedAtOf({ createdAt: new Date(T) })).toBe(T);
    expect(issuedAtOf({ createdAt: new Date(T).toISOString() })).toBe(T);
    expect(issuedAtOf({ createdAt: "not a date" })).toBeNull();
    expect(issuedAtOf({})).toBeNull();
  });
});

describe("an academy's stamp: that academy only (tenant B is never affected)", () => {
  const s = stamps(null, [[TENANT_A, T]]);

  it("refused while acting in the stamped academy", () => {
    expect(revokedInAcademy(s, T - 1, TENANT_A)).toBe(true);
  });

  it("the same credential in another academy is untouched", () => {
    expect(revokedInAcademy(s, T - 1, TENANT_B)).toBe(false);
    expect(revokedEverywhere(s, T - 1)).toBe(false);
  });

  it("no academy in the request: nothing to check", () => {
    expect(revokedInAcademy(s, T - 1, null)).toBe(false);
  });

  it("a credential issued after the academy's stamp works there again (a new sign-in)", () => {
    expect(revokedInAcademy(s, T + 1, TENANT_A)).toBe(false);
  });

  it("the every-academy stamp does not stand in for an academy's (two separate checks)", () => {
    expect(revokedInAcademy(stamps(T), T - 1, TENANT_A)).toBe(false);
  });
});

describe("stampsFromRows", () => {
  it("reads the every-academy row and one row per academy", () => {
    const s = stampsFromRows([
      { scope: EVERY_ACADEMY, revokedBefore: new Date(T) },
      { scope: TENANT_A, revokedBefore: new Date(T + 5).toISOString() },
    ]);
    expect(s.all).toBe(T);
    expect(s.tenants.get(TENANT_A)).toBe(T + 5);
    expect(s.tenants.has(TENANT_B)).toBe(false);
  });

  it("no rows: no stamps", () => {
    expect(stampsFromRows([])).toEqual({ all: null, tenants: new Map() });
  });

  it("a row whose time can't be read covers everything ever issued (refuses)", () => {
    const s = stampsFromRows([{ scope: EVERY_ACADEMY, revokedBefore: "garbage" }]);
    expect(revokedEverywhere(s, T)).toBe(true);
    expect(revokedEverywhere(s, Date.now())).toBe(true);
  });
});

describe("the causes", () => {
  it("removal, leaving and deprovisioning end one academy; every other cause every academy", () => {
    expect([...ACADEMY_CAUSES].sort()).toEqual(["deprovisioned", "left", "removed"]);
    for (const c of ACADEMY_CAUSES) expect(REVOCATION_CAUSES).toContain(c);
  });

  it('removal (ACA-2773) and "This wasn\'t me" are causes of the same one mechanism', () => {
    expect(REVOCATION_CAUSES).toContain("wasnt_me");
    expect(REVOCATION_CAUSES).toContain("removed");
    expect(REVOCATION_CAUSES).toContain("deprovisioned");
  });
});

describe("RevocationCache: at most five seconds, a miss that can't be read fails closed", () => {
  const clock = (start: number) => {
    let now = start;
    return {
      now: () => now,
      advance: (ms: number) => (now += ms),
      set: (ms: number) => (now = ms),
    };
  };

  it("serves from memory inside the TTL, reloads after it (a new stamp is seen within 5 s)", async () => {
    const c = clock(T);
    let stamp: number | null = null;
    let loads = 0;
    const cache = new RevocationCache(
      async () => {
        loads += 1;
        return stamps(stamp);
      },
      { clock: c.now },
    );
    expect((await cache.get("u1")).all).toBeNull();
    stamp = T + 10; // written on another instance
    c.advance(REVOCATION_TTL_MS - 1);
    expect((await cache.get("u1")).all).toBeNull();
    expect(loads).toBe(1);
    c.advance(1);
    expect((await cache.get("u1")).all).toBe(T + 10);
    expect(loads).toBe(2);
  });

  it("a load that throws is not cached and reaches the caller", async () => {
    let fail = true;
    let loads = 0;
    const cache = new RevocationCache(async () => {
      loads += 1;
      if (fail) throw new Error("database unavailable");
      return NO_STAMPS;
    });
    await expect(cache.get("u1")).rejects.toThrow("database unavailable");
    await expect(cache.get("u1")).rejects.toThrow("database unavailable");
    expect(loads).toBe(2);
    fail = false;
    await expect(cache.get("u1")).resolves.toBe(NO_STAMPS);
  });

  it("forget drops the writer's own entry at once", async () => {
    let stamp: number | null = null;
    const cache = new RevocationCache(async () => stamps(stamp));
    expect((await cache.get("u1")).all).toBeNull();
    stamp = T;
    cache.forget("u1");
    expect((await cache.get("u1")).all).toBe(T);
  });

  it("each member has their own entry: another member's stamp never reaches them", async () => {
    const byUser: Record<string, number | null> = { u1: T, u2: null };
    const cache = new RevocationCache(async (k) => stamps(byUser[k] ?? null));
    expect(revokedEverywhere(await cache.get("u1"), T - 1)).toBe(true);
    expect(revokedEverywhere(await cache.get("u2"), T - 1)).toBe(false);
  });

  it("a clock that went back reloads rather than trusting the entry", async () => {
    const c = clock(T);
    let loads = 0;
    const cache = new RevocationCache(
      async () => {
        loads += 1;
        return NO_STAMPS;
      },
      { clock: c.now },
    );
    await cache.get("u1");
    c.set(T - 1);
    await cache.get("u1");
    expect(loads).toBe(2);
  });

  it("refuses a TTL longer than five seconds, or none", () => {
    const load = async () => NO_STAMPS;
    expect(() => new RevocationCache(load, { ttlMs: REVOCATION_TTL_MS + 1 })).toThrow(RangeError);
    expect(() => new RevocationCache(load, { ttlMs: 0 })).toThrow(RangeError);
    expect(REVOCATION_TTL_MS).toBeLessThanOrEqual(5_000);
  });

  it("stays bounded: the oldest entry goes first", async () => {
    let loads = 0;
    const cache = new RevocationCache(
      async () => {
        loads += 1;
        return NO_STAMPS;
      },
      { max: 2 },
    );
    await cache.get("a");
    await cache.get("b");
    await cache.get("c"); // drops a
    await cache.get("b");
    expect(loads).toBe(3);
    await cache.get("a");
    expect(loads).toBe(4);
  });
});

describe("stale-while-error (CTO FIG-88): 5 minutes on the last good read, then closed", () => {
  const clock = (start: number) => {
    let now = start;
    return {
      now: () => now,
      advance: (ms: number) => (now += ms),
      set: (ms: number) => (now = ms),
    };
  };

  it("answers from the last good read for 5 minutes while reads fail, telling each time", async () => {
    const c = clock(T);
    let fail = false;
    const told: number[] = [];
    const cache = new RevocationCache(
      async () => {
        if (fail) throw new Error("db down");
        return stamps(T - 1);
      },
      { clock: c.now, staleMs: STALE_MAX_MS, onStale: (_k, age) => told.push(age) },
    );
    expect((await cache.get("u1")).all).toBe(T - 1);
    fail = true;
    c.set(T + 6_000);
    expect((await cache.get("u1")).all).toBe(T - 1);
    c.set(T + STALE_MAX_MS);
    expect((await cache.get("u1")).all).toBe(T - 1);
    // Each stale answer is told (the caller logs a line and counts the metric).
    expect(told).toEqual([6_000, STALE_MAX_MS]);
  });

  it("past 5 minutes it fails closed, and a member with no good read fails at once", async () => {
    const c = clock(T);
    let fail = false;
    const cache = new RevocationCache(
      async () => {
        if (fail) throw new Error("db down");
        return stamps(null);
      },
      { clock: c.now, staleMs: STALE_MAX_MS },
    );
    await cache.get("u1");
    fail = true;
    c.set(T + STALE_MAX_MS + 1);
    await expect(cache.get("u1")).rejects.toThrow("db down");
    // The entry is gone: it never comes back as stale.
    c.set(T + STALE_MAX_MS + 2);
    await expect(cache.get("u1")).rejects.toThrow("db down");
    await expect(cache.get("u2")).rejects.toThrow("db down");
  });

  it("a good read restarts the 5 minutes; a clock behind the read is never stale-usable", async () => {
    const c = clock(T);
    let fail = false;
    const cache = new RevocationCache(
      async () => {
        if (fail) throw new Error("db down");
        return stamps(null);
      },
      { clock: c.now, staleMs: STALE_MAX_MS },
    );
    await cache.get("u1");
    c.set(T + 4 * 60_000);
    await cache.get("u1"); // fresh read at T + 4 min
    fail = true;
    c.set(T + 8 * 60_000);
    await expect(cache.get("u1")).resolves.toEqual(stamps(null)); // 4 min old: still stale-usable
    c.set(T + 4 * 60_000 - 1);
    await expect(cache.get("u1")).rejects.toThrow("db down");
  });

  it("without a stale window a failed read refuses at once, and no window exceeds 5 minutes", async () => {
    const load = async () => NO_STAMPS;
    expect(() => new RevocationCache(load, { staleMs: STALE_MAX_MS + 1 })).toThrow(RangeError);
    expect(() => new RevocationCache(load, { staleMs: -1 })).toThrow(RangeError);
    expect(STALE_MAX_MS).toBe(5 * 60_000);
    const c = clock(T);
    let fail = false;
    const cache = new RevocationCache(
      async () => {
        if (fail) throw new Error("db down");
        return NO_STAMPS;
      },
      { clock: c.now },
    );
    await cache.get("u1");
    fail = true;
    c.set(T + REVOCATION_TTL_MS);
    await expect(cache.get("u1")).rejects.toThrow("db down");
  });
});
