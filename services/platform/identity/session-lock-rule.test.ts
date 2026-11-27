import { describe, expect, it } from "vitest";

import {
  IDLE_LOCK_MINUTES,
  idleLockMinutesOf,
  lockMoment,
  lockReasonOf,
  passkeyOriginAllowed,
  reportedOrigin,
  sessionLockedNow,
} from "./session-lock-rule";

/*
 * The member session lock's pure rules (session-lock-rule.ts): a lock holds until a factor is
 * proved after it, a new lock always lands after the last proof, the academy's idle setting stays
 * inside 5 to 60 minutes, and a passkey assertion counts only from our own host on the rp id.
 */

const T = 1_800_000_000_000;

describe("sessionLockedNow", () => {
  it("a session never locked is not locked", () => {
    expect(sessionLockedNow({ lockedAt: null, secondFactorAt: null }, T)).toBe(false);
    expect(sessionLockedNow({ lockedAt: null, secondFactorAt: T - 10 }, T)).toBe(false);
  });

  it("a lock holds until a factor is proved AFTER it", () => {
    expect(sessionLockedNow({ lockedAt: T - 1_000, secondFactorAt: null }, T)).toBe(true);
    expect(sessionLockedNow({ lockedAt: T - 1_000, secondFactorAt: T - 2_000 }, T)).toBe(true);
    expect(sessionLockedNow({ lockedAt: T - 1_000, secondFactorAt: T - 1_000 }, T)).toBe(true);
    expect(sessionLockedNow({ lockedAt: T - 1_000, secondFactorAt: T - 999 }, T)).toBe(false);
  });

  it("a factor stamped far in the future does not unlock (a minute of skew does)", () => {
    expect(sessionLockedNow({ lockedAt: T, secondFactorAt: T + 30_000 }, T)).toBe(false);
    expect(sessionLockedNow({ lockedAt: T, secondFactorAt: T + 10 * 60_000 }, T)).toBe(true);
  });

  it("a nonsense time is no proof", () => {
    expect(sessionLockedNow({ lockedAt: T - 5, secondFactorAt: Number.NaN }, T)).toBe(true);
    expect(sessionLockedNow({ lockedAt: Number.NaN, secondFactorAt: null }, T)).toBe(false);
  });
});

describe("lockMoment", () => {
  it("is now, but never at or before the last proof", () => {
    expect(lockMoment(T, null)).toBe(T);
    expect(lockMoment(T, T - 5_000)).toBe(T);
    // The database clock ran ahead: the unlock a moment ago must not satisfy the new lock.
    expect(lockMoment(T, T + 400)).toBe(T + 401);
    expect(sessionLockedNow({ lockedAt: lockMoment(T, T + 400), secondFactorAt: T + 400 }, T)).toBe(
      true,
    );
  });
});

describe("the academy's idle lock", () => {
  it("is 15 minutes unless a whole number from 5 to 60 was set", () => {
    expect(IDLE_LOCK_MINUTES).toEqual({ default: 15, min: 5, max: 60 });
    expect(idleLockMinutesOf(undefined)).toBe(15);
    expect(idleLockMinutesOf(null)).toBe(15);
    expect(idleLockMinutesOf(5)).toBe(5);
    expect(idleLockMinutesOf(60)).toBe(60);
    expect(idleLockMinutesOf(4)).toBe(15);
    expect(idleLockMinutesOf(61)).toBe(15);
    expect(idleLockMinutesOf(7.5)).toBe(15);
    expect(idleLockMinutesOf("30")).toBe(15);
  });

  it("a lock's reason is manual unless the idle timer said so", () => {
    expect(lockReasonOf("idle")).toBe("idle");
    expect(lockReasonOf("manual")).toBe("manual");
    expect(lockReasonOf(undefined)).toBe("manual");
    expect(lockReasonOf("anything")).toBe("manual");
  });
});

describe("the passkey step-up's origin", () => {
  const ours = (h: string) => h === "academorix.com" || h.endsWith(".academorix.com");
  it("is one of our hosts on the rp id, over https", () => {
    expect(passkeyOriginAllowed("https://academorix.com", "academorix.com", ours)).toBe(true);
    expect(passkeyOriginAllowed("https://ops.academorix.com", "academorix.com", ours)).toBe(true);
  });

  it("refuses another domain, plain http, a host we do not trust and a malformed value", () => {
    expect(passkeyOriginAllowed("https://academorix.co", "academorix.com", ours)).toBe(false);
    expect(passkeyOriginAllowed("https://evilacademorix.com", "academorix.com", () => true)).toBe(
      false,
    );
    expect(passkeyOriginAllowed("http://ops.academorix.com", "academorix.com", ours)).toBe(false);
    expect(passkeyOriginAllowed("https://site.academorix.com", "academorix.com", () => false)).toBe(
      false,
    );
    expect(passkeyOriginAllowed("https://ops.academorix.com/path", "academorix.com", ours)).toBe(
      false,
    );
    expect(passkeyOriginAllowed("not a url", "academorix.com", ours)).toBe(false);
  });

  it("takes plain http on localhost only", () => {
    expect(passkeyOriginAllowed("http://localhost:3200", "localhost", () => true)).toBe(true);
  });

  it("reads the origin the browser reported in clientDataJSON", () => {
    const cd = Buffer.from(
      JSON.stringify({ type: "webauthn.get", origin: "https://ops.academorix.com" }),
    ).toString("base64url");
    expect(reportedOrigin(cd)).toBe("https://ops.academorix.com");
    expect(reportedOrigin("!!")).toBeNull();
    expect(reportedOrigin(Buffer.from("[1]").toString("base64url"))).toBeNull();
  });
});
