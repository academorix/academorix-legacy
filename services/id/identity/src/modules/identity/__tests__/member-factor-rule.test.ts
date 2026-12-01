import { describe, expect, it } from "vitest";

import {
  inviteWindowOpen,
  isMemberEmailChangePath,
  isMemberEnrolmentFinishPath,
  isMemberFactorBoundPath,
  isMemberFactorGuardedPath,
  MEMBER_EMAIL_CHANGE_PATHS,
  MEMBER_ENROLMENT_FINISH_PATHS,
  MEMBER_FACTOR_BOUND_PATHS,
  memberFactorRequestDecision,
  memberFactorRouteDecision,
  SECOND_FACTOR_REQUIRED,
  sessionProved,
} from "../actions/member-factor-rule";

/*
 * ACA-2437, fresh since ACA-2769: once an account has a second factor, removing or re-keying one,
 * finishing an authenticator enrolment from a session and changing the address need a session that
 * proved a strong factor in the last few minutes. Pure; runs without Encore.
 */

const now = Date.parse("2026-11-29T10:00:00Z");
const ago = (ms: number) => new Date(now - ms);
const none = { sessionFactor: null, sessionFactorAt: null, impersonated: false };
const fresh = (f: string, msAgo = 60_000) => ({
  sessionFactor: f,
  sessionFactorAt: ago(msAgo),
  impersonated: false,
});
const base = { passkeys: 0, totpEnabled: false, recovery: false, now };

describe("the guarded routes", () => {
  it("cover removing a passkey and every authenticator route that reveals or turns it off", () => {
    expect([...MEMBER_FACTOR_BOUND_PATHS]).toEqual([
      "/passkey/delete-passkey",
      "/two-factor/disable",
      "/two-factor/get-totp-uri",
      "/two-factor/view-backup-codes",
    ]);
    for (const p of MEMBER_FACTOR_BOUND_PATHS) expect(isMemberFactorBoundPath(p)).toBe(true);
  });

  it("cover changing the sign-in address", () => {
    expect([...MEMBER_EMAIL_CHANGE_PATHS]).toEqual(["/change-email", "/email-otp/change-email"]);
    for (const p of MEMBER_EMAIL_CHANGE_PATHS) {
      expect(isMemberEmailChangePath(p)).toBe(true);
      expect(isMemberFactorGuardedPath(p)).toBe(true);
    }
  });

  it("leave starting an enrolment to backup-codes-plugin.ts (its recovery path is never refused twice)", () => {
    for (const p of [
      "/two-factor/enable",
      "/passkey/generate-register-options",
      "/passkey/verify-registration",
      "/two-factor/generate-backup-codes",
    ])
      expect(isMemberFactorGuardedPath(p)).toBe(false);
  });

  it("leave sign-in, listing and renaming alone", () => {
    for (const p of [
      "/passkey/verify-authentication",
      "/passkey/generate-authenticate-options",
      "/passkey/list-user-passkeys",
      "/passkey/update-passkey",
      "/two-factor/verify-backup-code",
      "/sign-in/email",
      "/magic-link/verify",
      "",
      null,
      undefined,
    ])
      expect(isMemberFactorGuardedPath(p)).toBe(false);
  });

  it("the enrolment-finishing routes are guarded but not factor-bound", () => {
    expect([...MEMBER_ENROLMENT_FINISH_PATHS]).toEqual([
      "/two-factor/verify-totp",
      "/two-factor/verify-otp",
    ]);
    for (const p of MEMBER_ENROLMENT_FINISH_PATHS) {
      expect(isMemberEnrolmentFinishPath(p)).toBe(true);
      expect(isMemberFactorGuardedPath(p)).toBe(true);
      expect(isMemberFactorBoundPath(p)).toBe(false);
    }
  });

  it("keeps the refusal code the apps key on", () => {
    expect(SECOND_FACTOR_REQUIRED).toBe("SECOND_FACTOR_REQUIRED");
  });
});

describe("sessionProved", () => {
  it("a strong factor in the window counts; the emailed code counts only for a standard act", () => {
    for (const f of ["totp", "backup_code", "passkey"]) {
      expect(sessionProved(fresh(f), "strong", now)).toBe(true);
      expect(sessionProved(fresh(f), "standard", now)).toBe(true);
    }
    expect(sessionProved(fresh("email_code"), "strong", now)).toBe(false);
    expect(sessionProved(fresh("email_code"), "standard", now)).toBe(true);
  });

  it("a stale proof, an unknown label, a missing time or an Impersonation Session never counts", () => {
    expect(sessionProved(fresh("totp", 11 * 60_000), "strong", now)).toBe(false);
    for (const f of ["", "TOTP", "password", "email_link"])
      expect(sessionProved(fresh(f), "standard", now)).toBe(false);
    expect(sessionProved({ ...fresh("totp"), sessionFactorAt: null }, "strong", now)).toBe(false);
    expect(sessionProved({ ...fresh("passkey"), impersonated: true }, "strong", now)).toBe(false);
  });

  it("reads the stored time as a date or an ISO string", () => {
    expect(
      sessionProved({ ...fresh("totp"), sessionFactorAt: ago(1_000).toISOString() }, "strong", now),
    ).toBe(true);
    expect(sessionProved({ ...fresh("totp"), sessionFactorAt: "not a date" }, "strong", now)).toBe(
      false,
    );
  });
});

describe("memberFactorRouteDecision", () => {
  it("removing or re-keying a factor needs a fresh strong proof once the account has one", () => {
    for (const path of MEMBER_FACTOR_BOUND_PATHS) {
      expect(memberFactorRouteDecision({ ...base, path, ...none })).toBe("allow");
      for (const account of [{ passkeys: 1 }, { totpEnabled: true }]) {
        expect(memberFactorRouteDecision({ ...base, ...account, path, ...none })).toBe(
          "factor_required",
        );
        expect(memberFactorRouteDecision({ ...base, ...account, path, ...fresh("passkey") })).toBe(
          "allow",
        );
        // A factor proved at sign-in an hour ago is not "just now".
        expect(
          memberFactorRouteDecision({ ...base, ...account, path, ...fresh("totp", 3_600_000) }),
        ).toBe("factor_required");
        // The mailbox never removes the enrolled factor.
        expect(
          memberFactorRouteDecision({ ...base, ...account, path, ...fresh("email_code") }),
        ).toBe("factor_required");
      }
    }
  });

  it("finishing an authenticator enrolment from a session that proved nothing is refused once a passkey exists", () => {
    for (const path of MEMBER_ENROLMENT_FINISH_PATHS) {
      expect(memberFactorRouteDecision({ ...base, passkeys: 1, path, ...none })).toBe(
        "factor_required",
      );
      expect(
        memberFactorRouteDecision({
          ...base,
          passkeys: 1,
          path,
          ...fresh("passkey"),
          impersonated: true,
        }),
      ).toBe("factor_required");
      expect(memberFactorRouteDecision({ ...base, passkeys: 1, path, ...fresh("passkey") })).toBe(
        "allow",
      );
      // The next sign-in after an approved operator recovery may finish it (no enrolment deadlock).
      expect(
        memberFactorRouteDecision({ ...base, passkeys: 1, recovery: true, path, ...none }),
      ).toBe("allow");
      // No factor at all: the first authenticator needs a fresh standard proof (ACA-2769 D1).
      expect(memberFactorRouteDecision({ ...base, path, ...none })).toBe("factor_required");
      expect(memberFactorRouteDecision({ ...base, path, ...fresh("email_code") })).toBe("allow");
      // Two-step already on: the code only checks a factor the account has, nothing is added.
      expect(
        memberFactorRouteDecision({ ...base, passkeys: 1, totpEnabled: true, path, ...none }),
      ).toBe("allow");
    }
  });

  it("finishing the FIRST authenticator (no factor yet) needs a fresh standard proof, an operator's invite or a recovery (ACA-2769 D1)", () => {
    for (const path of MEMBER_ENROLMENT_FINISH_PATHS) {
      // Refused: a stolen session alone, a stale emailed code, an unknown label, a support session.
      expect(memberFactorRouteDecision({ ...base, path, ...none })).toBe("factor_required");
      expect(
        memberFactorRouteDecision({ ...base, path, ...fresh("email_code", 11 * 60_000) }),
      ).toBe("factor_required");
      expect(memberFactorRouteDecision({ ...base, path, ...fresh("email_link") })).toBe(
        "factor_required",
      );
      expect(
        memberFactorRouteDecision({
          ...base,
          path,
          ...fresh("email_code"),
          impersonated: true,
        }),
      ).toBe("factor_required");
      expect(
        memberFactorRouteDecision({ ...base, invited: true, path, ...none, impersonated: true }),
      ).toBe("factor_required");
      // Allowed: the code emailed to the member's own address in the last few minutes.
      expect(memberFactorRouteDecision({ ...base, path, ...fresh("email_code") })).toBe("allow");
      // Allowed: an operator inside its roster invite window (it never gets the emailed code).
      expect(memberFactorRouteDecision({ ...base, invited: true, path, ...none })).toBe("allow");
      // Allowed: the next sign-in after an approved operator recovery (no enrolment deadlock).
      expect(memberFactorRouteDecision({ ...base, recovery: true, path, ...none })).toBe("allow");
    }
  });

  it("changing the address: a fresh strong proof with a factor; any fresh proof, the emailed code too, without", () => {
    for (const path of MEMBER_EMAIL_CHANGE_PATHS) {
      expect(memberFactorRouteDecision({ ...base, path, ...none })).toBe("factor_required");
      expect(memberFactorRouteDecision({ ...base, path, ...fresh("email_code") })).toBe("allow");
      expect(memberFactorRouteDecision({ ...base, path, ...fresh("email_code", 3_600_000) })).toBe(
        "factor_required",
      );
      expect(
        memberFactorRouteDecision({ ...base, passkeys: 1, path, ...fresh("email_code") }),
      ).toBe("factor_required");
      expect(
        memberFactorRouteDecision({ ...base, totpEnabled: true, path, ...fresh("totp") }),
      ).toBe("allow");
    }
  });

  it("leaves every other route alone", () => {
    for (const path of ["/passkey/verify-authentication", "/two-factor/enable", null])
      expect(
        memberFactorRouteDecision({ ...base, passkeys: 3, totpEnabled: true, path, ...none }),
      ).toBe("allow");
  });
});

describe("inviteWindowOpen (an operator's way to a first factor)", () => {
  it("is open only for an operator whose roster window has not closed", () => {
    const later = new Date(now + 86_400_000).toISOString();
    const earlier = new Date(now - 1).toISOString();
    expect(inviteWindowOpen({ operator: true, enrolUntil: later }, now)).toBe(true);
    expect(inviteWindowOpen({ operator: true, enrolUntil: earlier }, now)).toBe(false);
    expect(inviteWindowOpen({ operator: true, enrolUntil: null }, now)).toBe(false);
    expect(inviteWindowOpen({ operator: true, enrolUntil: "not a date" }, now)).toBe(false);
    // A member is never "invited": their way is the emailed code.
    expect(inviteWindowOpen({ operator: false, enrolUntil: later }, now)).toBe(false);
  });
});

describe("memberFactorRequestDecision (a cookie and a Bearer header in one request)", () => {
  it("passes only when every session the request names passes", () => {
    expect(memberFactorRequestDecision(["allow"])).toBe("allow");
    expect(memberFactorRequestDecision(["allow", "allow"])).toBe("allow");
    // A cookie of an account with no factor beside a Bearer of a victim's emailed-link session.
    expect(memberFactorRequestDecision(["allow", "factor_required"])).toBe("factor_required");
    expect(memberFactorRequestDecision(["factor_required", "allow"])).toBe("factor_required");
  });
});
