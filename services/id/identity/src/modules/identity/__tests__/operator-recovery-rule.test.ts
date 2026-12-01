import { describe, expect, it } from "vitest";

import {
  RECOVERY_CONFIRM_PATH,
  RECOVERY_ENROL_PATHS,
  RECOVERY_USABLE_MS,
  RECOVERY_WAIT_HOURS_MAX,
  RECOVERY_WAIT_HOURS_MIN,
  RECOVERY_WAIT_MS,
  RECOVERY_WAIT_SETTING,
  recoveryCancellable,
  recoveryCovers,
  recoveryDecisionVerdict,
  recoveryLetsSessionEnrol,
  recoveryStatusNow,
  recoveryStatusOf,
  recoveryWaitHours,
} from "../actions/operator-recovery-rule";

/* ACA-2707: operator recovery, as pure rules. */

const now = Date.parse("2026-11-28T22:00:00Z");
const base = {
  decision: "approve" as const,
  status: "pending" as const,
  requesterId: "usr_requester",
  approverId: "usr_approver",
  approverHasPlatformConfig: true,
  approverFactorFresh: true,
  waitUntil: new Date(now - 1),
  now,
};

describe("the waiting period and the window", () => {
  it("waits 24 hours by default and lets an approval be used for 24 hours", () => {
    expect(RECOVERY_WAIT_MS).toBe(24 * 3_600_000);
    expect(RECOVERY_USABLE_MS).toBe(24 * 3_600_000);
    expect(RECOVERY_WAIT_SETTING).toBe("identity.operatorRecovery.waitHours");
  });

  it("the wait setting can lengthen the wait up to a week, never shorten it below 24 hours", () => {
    expect(RECOVERY_WAIT_HOURS_MIN).toBe(24);
    expect(RECOVERY_WAIT_HOURS_MAX).toBe(168);
    expect(recoveryWaitHours(48)).toBe(48);
    expect(recoveryWaitHours(168)).toBe(168);
    // Shorter, longer, fractional, unreadable: the 24-hour floor.
    for (const v of [0, 1, 23, 169, 36.5, -24, Number.NaN, "48", null, undefined])
      expect(recoveryWaitHours(v)).toBe(24);
  });

  it("an approval stops counting 24 hours after it was given (ACA-2707 D4)", () => {
    const decided = Date.parse("2026-11-28T10:00:00Z");
    const usableUntil = new Date(decided + RECOVERY_USABLE_MS);
    const at = (ms: number) =>
      recoveryLetsSessionEnrol({
        status: "approved",
        decidedAt: new Date(decided),
        usableUntil,
        sessionCreatedAt: new Date(decided + 60_000),
        now: ms,
      });
    expect(at(decided + 23 * 3_600_000)).toBe(true);
    expect(at(decided + 24 * 3_600_000)).toBe(false);
    expect(at(decided + 7 * 24 * 3_600_000 - 1)).toBe(false);
    expect(
      recoveryStatusNow({ status: "approved", usableUntil, now: decided + 24 * 3_600_000 }),
    ).toBe("lapsed");
  });
});

describe("who may decide", () => {
  it("another operator with platform_config and a fresh factor approves after the wait", () => {
    expect(recoveryDecisionVerdict(base)).toEqual({ ok: true });
  });

  it("refuses an operator without platform_config", () => {
    expect(recoveryDecisionVerdict({ ...base, approverHasPlatformConfig: false })).toEqual({
      ok: false,
      refusal: "not_allowed",
    });
  });

  it("refuses an approver whose own second factor is not fresh", () => {
    expect(recoveryDecisionVerdict({ ...base, approverFactorFresh: false })).toEqual({
      ok: false,
      refusal: "stale_factor",
    });
  });

  it("refuses self-approval, and self-decline too", () => {
    for (const decision of ["approve", "decline"] as const)
      expect(recoveryDecisionVerdict({ ...base, decision, approverId: base.requesterId })).toEqual({
        ok: false,
        refusal: "self",
      });
  });

  it("refuses an approval before the waiting period has passed; a decline may come at any time", () => {
    const early = { ...base, waitUntil: new Date(now + 60_000) };
    expect(recoveryDecisionVerdict(early)).toEqual({ ok: false, refusal: "waiting" });
    expect(recoveryDecisionVerdict({ ...early, decision: "decline" })).toEqual({ ok: true });
    expect(recoveryDecisionVerdict({ ...base, waitUntil: "not a date" })).toEqual({
      ok: false,
      refusal: "waiting",
    });
  });

  it("refuses a request that is no longer pending", () => {
    for (const status of ["approved", "declined", "cancelled", "used", "lapsed"] as const)
      expect(recoveryDecisionVerdict({ ...base, status })).toEqual({
        ok: false,
        refusal: "not_pending",
      });
  });

  it("checks in an order that tells someone who may not decide nothing about the request", () => {
    // No platform_config AND not pending AND early: the first answer is "not allowed".
    expect(
      recoveryDecisionVerdict({
        ...base,
        approverHasPlatformConfig: false,
        status: "used",
        waitUntil: new Date(now + 60_000),
      }),
    ).toEqual({ ok: false, refusal: "not_allowed" });
  });
});

describe("what an approval allows", () => {
  const decidedAt = new Date(now - 60_000);
  const usableUntil = new Date(now + RECOVERY_USABLE_MS);
  const ok = {
    status: "approved" as const,
    decidedAt,
    usableUntil,
    sessionCreatedAt: new Date(now - 30_000),
    now,
  };

  it("lets the NEXT sign-in enrol a factor (a session made after the approval)", () => {
    expect(recoveryLetsSessionEnrol(ok)).toBe(true);
    // The session that asked (made before the approval) does not: sign in again.
    expect(recoveryLetsSessionEnrol({ ...ok, sessionCreatedAt: new Date(now - 120_000) })).toBe(
      false,
    );
  });

  it("allows nothing when pending, declined, cancelled, used, lapsed, or past its window", () => {
    for (const status of ["pending", "declined", "cancelled", "used", "lapsed"] as const)
      expect(recoveryLetsSessionEnrol({ ...ok, status })).toBe(false);
    expect(recoveryLetsSessionEnrol({ ...ok, usableUntil: new Date(now - 1) })).toBe(false);
    expect(recoveryLetsSessionEnrol({ ...ok, decidedAt: null })).toBe(false);
  });

  it("reads an unused approval past its window as lapsed (never silently gone)", () => {
    expect(recoveryStatusNow({ status: "approved", usableUntil, now })).toBe("approved");
    expect(recoveryStatusNow({ status: "approved", usableUntil: new Date(now - 1), now })).toBe(
      "lapsed",
    );
    expect(recoveryStatusNow({ status: "pending", usableUntil: null, now })).toBe("pending");
  });

  it("reads an unknown stored status as lapsed (fail closed)", () => {
    expect(recoveryStatusOf("approved")).toBe("approved");
    expect(recoveryStatusOf("whatever")).toBe("lapsed");
  });
});

describe("which routes an approval opens (ACA-2707 D4: deny by default)", () => {
  it("is exactly a new authenticator set-up and a passkey registration (a new path here is a security decision)", () => {
    expect([...RECOVERY_ENROL_PATHS]).toEqual([
      "/two-factor/enable",
      "/passkey/generate-register-options",
      "/passkey/verify-registration",
    ]);
    expect(RECOVERY_CONFIRM_PATH).toBe("/two-factor/verify-totp");
  });

  it("never opens a route that reads back, re-keys, turns off or removes a factor, or changes the account", () => {
    const closed = [
      "/two-factor/get-totp-uri",
      "/two-factor/generate-backup-codes",
      "/two-factor/view-backup-codes",
      "/two-factor/verify-backup-code",
      "/two-factor/disable",
      "/two-factor/send-otp",
      "/two-factor/verify-otp",
      "/totp/generate",
      "/passkey/delete-passkey",
      "/passkey/update-passkey",
      "/passkey/list-user-passkeys",
      "/revoke-session",
      "/revoke-sessions",
      "/revoke-other-sessions",
      "/change-email",
      "/update-user",
      "/link-social",
      "/unlink-account",
      "/delete-user",
      "/phone-number/verify",
      "",
    ];
    for (const path of closed) {
      expect(recoveryCovers(path)).toBe(false);
      expect(recoveryCovers(path, { twoStepOn: false })).toBe(false);
      expect(recoveryCovers(path, { twoStepOn: true })).toBe(false);
    }
    expect(recoveryCovers(null)).toBe(false);
    expect(recoveryCovers(undefined)).toBe(false);
  });

  it("opens the enrol routes, and the first code only while two-step is off (unknown: closed)", () => {
    for (const path of RECOVERY_ENROL_PATHS) expect(recoveryCovers(path)).toBe(true);
    expect(recoveryCovers(RECOVERY_CONFIRM_PATH, { twoStepOn: false })).toBe(true);
    expect(recoveryCovers(RECOVERY_CONFIRM_PATH, { twoStepOn: true })).toBe(false);
    expect(recoveryCovers(RECOVERY_CONFIRM_PATH)).toBe(false);
  });
});

describe("withdrawing a request (ACA-2707 wave 0)", () => {
  it("the requester may withdraw only a pending request: nothing ran yet", () => {
    expect(recoveryCancellable("pending")).toBe(true);
    for (const status of ["approved", "declined", "cancelled", "used", "lapsed"] as const)
      expect(recoveryCancellable(status)).toBe(false);
  });

  it("reads a stored cancelled request back as cancelled", () => {
    expect(recoveryStatusOf("cancelled")).toBe("cancelled");
    expect(recoveryStatusNow({ status: "cancelled", usableUntil: null, now })).toBe("cancelled");
  });
});
