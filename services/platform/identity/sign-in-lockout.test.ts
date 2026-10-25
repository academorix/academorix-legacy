import type { IntKeyspace } from "encore.dev/storage/cache";
import { describe, expect, it } from "vitest";

import { hashed, type RateLimitKey } from "../../lib/rate-limit";
import {
  dbFailureCounter,
  isLockedOut,
  recordFailedSignIn,
  SIGN_IN_LOCKOUT,
  signInLockoutPlugin,
} from "./sign-in-lockout";

/* Per-account lockout (7.13): counted per hashed email, fixed 15-minute window. */

function memoryCounter() {
  const store = new Map<string, number>();
  const id = (k: RateLimitKey) => `${k.bucket}/${k.key}/${k.window}`;
  return {
    store,
    counter: {
      async increment(k: RateLimitKey, by: number) {
        const n = (store.get(id(k)) ?? 0) + by;
        store.set(id(k), n);
        return n;
      },
      async get(k: RateLimitKey) {
        return store.get(id(k));
      },
    } as unknown as IntKeyspace<RateLimitKey>,
  };
}

const T0 = Date.UTC(2026, 9, 17, 10, 0, 0); // a window boundary (15-min aligned)

describe("per-account sign-in lockout", () => {
  it("locks after max wrong passwords in the window, not before", async () => {
    const { counter } = memoryCounter();
    for (let i = 1; i < SIGN_IN_LOCKOUT.max; i++) {
      expect(await recordFailedSignIn(counter, "reem@example.com", T0)).toBe(i);
      expect(await isLockedOut(counter, "reem@example.com", T0)).toBe(false);
    }
    expect(await recordFailedSignIn(counter, "reem@example.com", T0)).toBe(SIGN_IN_LOCKOUT.max);
    expect(await isLockedOut(counter, "reem@example.com", T0)).toBe(true);
  });

  it("resets when the window ends", async () => {
    const { counter } = memoryCounter();
    for (let i = 0; i < SIGN_IN_LOCKOUT.max; i++)
      await recordFailedSignIn(counter, "reem@example.com", T0);
    expect(await isLockedOut(counter, "reem@example.com", T0 + SIGN_IN_LOCKOUT.windowMs - 1)).toBe(
      true,
    );
    expect(await isLockedOut(counter, "reem@example.com", T0 + SIGN_IN_LOCKOUT.windowMs)).toBe(
      false,
    );
  });

  it("counts per account, case-insensitively, and never stores the raw email", async () => {
    const { counter, store } = memoryCounter();
    for (let i = 0; i < SIGN_IN_LOCKOUT.max; i++)
      await recordFailedSignIn(counter, i % 2 ? "Reem@Example.com" : "reem@example.com", T0);
    expect(await isLockedOut(counter, "REEM@example.com", T0)).toBe(true);
    expect(await isLockedOut(counter, "other@example.com", T0)).toBe(false);
    const keys = [...store.keys()].join("\n");
    expect(keys).not.toContain("reem");
    expect(keys).toContain(hashed(SIGN_IN_LOCKOUT.bucket, "reem@example.com"));
  });

  it("fails open when the cache is down", async () => {
    const broken = {
      async increment() {
        throw new Error("down");
      },
      async get() {
        throw new Error("down");
      },
    } as unknown as IntKeyspace<RateLimitKey>;
    expect(await recordFailedSignIn(broken, "reem@example.com", T0)).toBe(0);
    expect(await isLockedOut(broken, "reem@example.com", T0)).toBe(false);
  });

  it("hooks only password sign-in, and only when enabled", () => {
    const on = signInLockoutPlugin(memoryCounter().counter, true, async () => {});
    const off = signInLockoutPlugin(memoryCounter().counter, false, async () => {});
    const match = (p: typeof on, path: string) =>
      [...(p.hooks?.before ?? []), ...(p.hooks?.after ?? [])].map((h) =>
        h.matcher({ path } as never),
      );
    expect(match(on, "/sign-in/email")).toEqual([true, true]);
    expect(match(on, "/sign-in/magic-link")).toEqual([false, false]);
    expect(match(off, "/sign-in/email")).toEqual([false, false]);
  });

  it("CON-018: the database counter locks across instances (no in-memory cache)", async () => {
    const counter = dbFailureCounter();
    const email = `lockout-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`;
    for (let i = 1; i < SIGN_IN_LOCKOUT.max; i++) {
      expect(await recordFailedSignIn(counter, email)).toBe(i);
      expect(await isLockedOut(counter, email)).toBe(false);
    }
    expect(await recordFailedSignIn(counter, email)).toBe(SIGN_IN_LOCKOUT.max);
    // A second counter object (another instance) reads the same count.
    expect(await isLockedOut(dbFailureCounter(), email)).toBe(true);
    expect(await isLockedOut(dbFailureCounter(), `other-${email}`)).toBe(false);
  });
});
