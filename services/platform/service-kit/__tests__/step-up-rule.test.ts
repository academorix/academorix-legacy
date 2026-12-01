import { describe, expect, it } from "vitest";

import type { SecondFactor } from "../auth-data";
import {
  emailedCodeCounts,
  freshWindowMs,
  hasFresh,
  STEP_UP_MAX_AGE_MS,
  STRONG_SECOND_FACTORS,
} from "../step-up-rule";

/* ACA-2769: the pure half of requireFresh(kind, window). Runs without Encore. */

const now = Date.parse("2026-11-29T10:00:00Z");
const ago = (ms: number) => new Date(now - ms).toISOString();
const proved = (secondFactor: SecondFactor | null, msAgo = 1_000) => ({
  secondFactor,
  secondFactorAt: ago(msAgo),
  actingFor: null,
});
const actingFor = {
  operatorUserID: "usr_x",
  operatorName: "Op",
  grantID: "sag_x",
  grantScope: "academy",
  sessionID: "ims_x",
  special: false,
  expiresAt: ago(-60_000),
};

describe("strong acts", () => {
  it("take an authenticator code, a backup code or a passkey", () => {
    expect([...STRONG_SECOND_FACTORS]).toEqual(["totp", "backup_code", "passkey"]);
    for (const f of STRONG_SECOND_FACTORS)
      expect(hasFresh(proved(f), "strong", { now })).toBe(true);
  });

  it("never take the emailed code, nor a proof with no label", () => {
    expect(hasFresh(proved("email_code"), "strong", { now })).toBe(false);
    expect(hasFresh(proved(null), "strong", { now })).toBe(false);
    expect(emailedCodeCounts(proved("email_code"), "strong")).toBe(false);
  });
});

describe("standard acts", () => {
  it("take any factor for a member, the emailed code included", () => {
    for (const f of ["totp", "backup_code", "passkey", "email_code"] as const)
      expect(hasFresh(proved(f), "standard", { now })).toBe(true);
    // A row stamped before labels existed keeps counting for a member, as it always did.
    expect(hasFresh(proved(null), "standard", { now })).toBe(true);
  });

  it("never take the emailed code from an operator, an official or a realm with its factor due", () => {
    const barred = [
      { ...proved("email_code"), operator: true },
      { ...proved("email_code"), principal: "authority" as const },
      { ...proved("email_code"), realmFactorDue: true },
    ];
    for (const a of barred) {
      expect(emailedCodeCounts(a, "standard")).toBe(false);
      expect(hasFresh(a, "standard", { now })).toBe(false);
      // For them a standard act is a strong one: a label-less proof does not count either.
      expect(hasFresh({ ...a, secondFactor: null }, "standard", { now })).toBe(false);
      expect(hasFresh({ ...a, secondFactor: "passkey" }, "standard", { now })).toBe(true);
    }
  });
});

describe("the window", () => {
  it("is 10 minutes by default; the act's or the realm's shorter window wins; never past an hour", () => {
    expect(freshWindowMs({})).toBe(STEP_UP_MAX_AGE_MS);
    expect(freshWindowMs({}, 5)).toBe(5 * 60_000);
    expect(freshWindowMs({ stepUpMinutes: 3 }, 5)).toBe(3 * 60_000);
    expect(freshWindowMs({ stepUpMinutes: 30 })).toBe(30 * 60_000);
    expect(freshWindowMs({ stepUpMinutes: 600 })).toBe(60 * 60_000);
    expect(freshWindowMs({}, 600)).toBe(10 * 60_000);
    expect(freshWindowMs({}, 0)).toBe(10 * 60_000);
    expect(freshWindowMs({}, -4)).toBe(10 * 60_000);
  });

  it("decides freshness", () => {
    expect(hasFresh(proved("totp", 4 * 60_000), "strong", { now, windowMinutes: 5 })).toBe(true);
    expect(hasFresh(proved("totp", 6 * 60_000), "strong", { now, windowMinutes: 5 })).toBe(false);
    expect(hasFresh(proved("totp", STEP_UP_MAX_AGE_MS), "strong", { now })).toBe(true);
    expect(hasFresh(proved("totp", STEP_UP_MAX_AGE_MS + 1), "strong", { now })).toBe(false);
  });
});

describe("refusals", () => {
  it("a proof from more than a minute in the future, a malformed or a missing one", () => {
    expect(hasFresh(proved("totp", -59_000), "strong", { now })).toBe(true);
    expect(hasFresh(proved("totp", -5 * 60_000), "strong", { now })).toBe(false);
    expect(hasFresh({ ...proved("totp"), secondFactorAt: "not a date" }, "strong", { now })).toBe(
      false,
    );
    expect(hasFresh({ ...proved("totp"), secondFactorAt: null }, "standard", { now })).toBe(false);
  });

  it("never inside an Impersonation Session, whatever was proved", () => {
    for (const f of ["totp", "backup_code", "passkey", "email_code"] as const)
      for (const kind of ["standard", "strong"] as const)
        expect(hasFresh({ ...proved(f), actingFor }, kind, { now })).toBe(false);
  });
});
