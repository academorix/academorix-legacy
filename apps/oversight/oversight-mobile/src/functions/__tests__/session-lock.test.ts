/*
 * The biometric lock's rules (lib/session-lock.ts): when it closes, when it opens, what it counts and
 * when the app's screens are covered.
 */
import { describe, expect, it } from "vitest";

import {
  BIOMETRIC_TRIES,
  INITIAL_LOCK,
  LOCK_AFTER_MS,
  isCovered,
  lockApplies,
  lockReducer,
  triesLeft,
  unlockMethod,
  type LockEvent,
  type LockState,
} from "../session-lock";

const run = (events: LockEvent[], from: LockState = INITIAL_LOCK) =>
  events.reduce(lockReducer, from);

const openedOnKeptSession = run([{ type: "session", signedIn: true, firstRead: true }]);
const signedInNow = run([
  { type: "session", signedIn: false, firstRead: true },
  { type: "session", signedIn: true, firstRead: false },
]);

describe("lockReducer", () => {
  it("locks a session the app finds when it opens", () => {
    expect(openedOnKeptSession.phase).toBe("locked");
    expect(openedOnKeptSession.signedIn).toBe(true);
  });

  it("does not lock a sign-in made in this run of the app", () => {
    expect(signedInNow.phase).toBe("open");
    expect(signedInNow.signedIn).toBe(true);
  });

  it("does not lock again on a repeated session answer", () => {
    expect(run([{ type: "session", signedIn: true, firstRead: false }], signedInNow)).toBe(
      signedInNow,
    );
  });

  it("forgets everything when the session ends", () => {
    expect(
      run([{ type: "session", signedIn: false, firstRead: false }], openedOnKeptSession),
    ).toEqual(INITIAL_LOCK);
  });

  it("stays open after a short time away", () => {
    const s = run(
      [
        { type: "hidden", at: 1_000 },
        { type: "visible", at: 1_000 + LOCK_AFTER_MS - 1 },
      ],
      signedInNow,
    );
    expect(s.phase).toBe("open");
    expect(s.hiddenAt).toBeNull();
  });

  it("locks after the time away, counted from the first time the app left", () => {
    const s = run(
      [
        { type: "hidden", at: 1_000 },
        // iOS goes inactive, then background: the first moment counts.
        { type: "hidden", at: 1_000 + LOCK_AFTER_MS / 2 },
        { type: "visible", at: 1_000 + LOCK_AFTER_MS },
      ],
      signedInNow,
    );
    expect(s.phase).toBe("locked");
  });

  it("locks when the clock went backwards while away", () => {
    const s = run(
      [
        { type: "hidden", at: 50_000 },
        { type: "visible", at: 10_000 },
      ],
      signedInNow,
    );
    expect(s.phase).toBe("locked");
  });

  it("never locks when nobody is signed in", () => {
    const s = run([
      { type: "hidden", at: 0 },
      { type: "visible", at: LOCK_AFTER_MS * 10 },
    ]);
    expect(s.phase).toBe("open");
  });

  it("opens on a recognised face and clears the count", () => {
    const s = run(
      [
        { type: "result", result: { ok: false, reason: "failed" } },
        { type: "result", result: { ok: true } },
      ],
      openedOnKeptSession,
    );
    expect(s.phase).toBe("open");
    expect(s.failures).toBe(0);
    expect(s.lastFailure).toBeNull();
  });

  it("counts a face that was not recognised, but not a cancel", () => {
    const s = run(
      [
        { type: "result", result: { ok: false, reason: "failed" } },
        { type: "result", result: { ok: false, reason: "cancelled" } },
      ],
      openedOnKeptSession,
    );
    expect(s.phase).toBe("locked");
    expect(s.failures).toBe(1);
    expect(s.lastFailure).toBe("cancelled");
    expect(triesLeft(s)).toBe(BIOMETRIC_TRIES - 1);
  });

  it("asks for the passcode after a lockout", () => {
    const s = run(
      [{ type: "result", result: { ok: false, reason: "lockout" } }],
      openedOnKeptSession,
    );
    expect(triesLeft(s)).toBe(0);
    expect(s.lastFailure).toBe("lockout");
  });

  it("never goes below zero tries", () => {
    const fail: LockEvent = { type: "result", result: { ok: false, reason: "failed" } };
    const s = run(
      Array.from({ length: BIOMETRIC_TRIES + 3 }, () => fail),
      openedOnKeptSession,
    );
    expect(triesLeft(s)).toBe(0);
  });

  it("ignores a late answer once the app is open", () => {
    const s = run([{ type: "result", result: { ok: false, reason: "failed" } }], signedInNow);
    expect(s).toBe(signedInNow);
  });

  it("starts a fresh count each time it locks", () => {
    const s = run(
      [
        { type: "result", result: { ok: true } },
        { type: "hidden", at: 0 },
        { type: "visible", at: LOCK_AFTER_MS },
      ],
      run([{ type: "result", result: { ok: false, reason: "failed" } }], openedOnKeptSession),
    );
    expect(s.phase).toBe("locked");
    expect(s.failures).toBe(0);
  });
});

describe("lockApplies", () => {
  it("needs the flag and something to unlock with", () => {
    expect(lockApplies(true, "face")).toBe(true);
    expect(lockApplies(true, "device_credential")).toBe(true);
    expect(lockApplies(true, "none")).toBe(false);
    expect(lockApplies(true, null)).toBe(false);
    expect(lockApplies(false, "face")).toBe(false);
  });
});

describe("isCovered", () => {
  const base = {
    flagOn: true,
    signedIn: true,
    kind: "face" as const,
    lock: signedInNow,
    active: true,
  };

  it("shows the app when open and in front", () => {
    expect(isCovered(base)).toBe(false);
  });

  it("covers while locked, while away and before the phone answers", () => {
    expect(isCovered({ ...base, lock: openedOnKeptSession })).toBe(true);
    expect(isCovered({ ...base, active: false })).toBe(true);
    expect(isCovered({ ...base, kind: null })).toBe(true);
  });

  it("covers the render before the lock has seen the session", () => {
    expect(isCovered({ ...base, lock: INITIAL_LOCK })).toBe(true);
  });

  it("never covers with the flag off, signed out, or with nothing to unlock with", () => {
    expect(isCovered({ ...base, flagOn: false, lock: openedOnKeptSession })).toBe(false);
    expect(isCovered({ ...base, signedIn: false, kind: null })).toBe(false);
    expect(isCovered({ ...base, kind: "none", lock: openedOnKeptSession })).toBe(false);
  });
});

describe("unlockMethod", () => {
  it("uses the phone's own words", () => {
    expect(unlockMethod("face", "ios")).toBe("faceId");
    expect(unlockMethod("fingerprint", "ios")).toBe("touchId");
    expect(unlockMethod("face", "android")).toBe("face");
    expect(unlockMethod("fingerprint", "android")).toBe("fingerprint");
    expect(unlockMethod("iris", "android")).toBe("other");
    expect(unlockMethod("device_credential", "ios")).toBe("passcode");
  });
});
