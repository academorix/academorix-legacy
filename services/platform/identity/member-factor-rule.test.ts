import { describe, expect, it } from "vitest";

import {
  isMemberEnrolmentFinishPath,
  isMemberFactorBoundPath,
  isMemberFactorGuardedPath,
  MEMBER_ENROLMENT_FINISH_PATHS,
  MEMBER_FACTOR_BOUND_PATHS,
  memberFactorDecision,
  memberFactorRequestDecision,
  memberFactorRouteDecision,
  SECOND_FACTOR_REQUIRED,
} from "./member-factor-rule";

/* ACA-2437: once an account has a second factor, changing its factors needs a session that proved one. */
describe("memberFactorDecision", () => {
  const base = { hasFactor: true, sessionFactor: null as unknown, impersonated: false };

  it("an account with no factor may enrol its first one from any session", () => {
    for (const sessionFactor of [null, undefined, "", "totp", "passkey"])
      expect(memberFactorDecision({ ...base, hasFactor: false, sessionFactor })).toBe("allow");
  });

  it("an account with a factor needs a session that proved one", () => {
    // An emailed link, a password sign-in on a trusted device, a phone code: no factor.
    expect(memberFactorDecision(base)).toBe("factor_required");
    expect(memberFactorDecision({ ...base, sessionFactor: undefined })).toBe("factor_required");
    for (const f of ["totp", "backup_code", "passkey"])
      expect(memberFactorDecision({ ...base, sessionFactor: f })).toBe("allow");
  });

  it("reads the stored factor strictly: anything unknown is none", () => {
    for (const sessionFactor of ["", "TOTP", "password", "email_link", 1, true, {}, ["totp"]])
      expect(memberFactorDecision({ ...base, sessionFactor })).toBe("factor_required");
  });

  it("an Impersonation Session never counts as having proved the member's factor", () => {
    for (const f of ["totp", "backup_code", "passkey"])
      expect(memberFactorDecision({ ...base, sessionFactor: f, impersonated: true })).toBe(
        "factor_required",
      );
  });
});

describe("the guarded routes", () => {
  it("cover adding and removing a passkey and every authenticator route open to a passwordless account", () => {
    expect(MEMBER_FACTOR_BOUND_PATHS).toEqual(
      expect.arrayContaining([
        "/passkey/generate-register-options",
        "/passkey/verify-registration",
        "/passkey/delete-passkey",
        "/two-factor/enable",
        "/two-factor/disable",
        "/two-factor/generate-backup-codes",
        "/two-factor/get-totp-uri",
      ]),
    );
    for (const p of MEMBER_FACTOR_BOUND_PATHS) expect(isMemberFactorBoundPath(p)).toBe(true);
  });

  it("leave sign-in, listing and renaming alone", () => {
    for (const p of [
      "/passkey/verify-authentication",
      "/passkey/generate-authenticate-options",
      "/passkey/list-user-passkeys",
      "/passkey/update-passkey",
      "/two-factor/verify-totp",
      "/two-factor/verify-backup-code",
      "/sign-in/email",
      "/magic-link/verify",
      "",
      null,
      undefined,
    ])
      expect(isMemberFactorBoundPath(p)).toBe(false);
  });

  it("keeps the refusal code the apps key on", () => {
    expect(SECOND_FACTOR_REQUIRED).toBe("SECOND_FACTOR_REQUIRED");
  });
});

describe("memberFactorRouteDecision", () => {
  const none = { sessionFactor: null as unknown, impersonated: false };
  const proved = { sessionFactor: "passkey" as unknown, impersonated: false };

  it("a factor-bound route counts a passkey or two-step as a factor", () => {
    for (const path of MEMBER_FACTOR_BOUND_PATHS) {
      expect(memberFactorRouteDecision({ path, passkeys: 0, totpEnabled: false, ...none })).toBe(
        "allow",
      );
      expect(memberFactorRouteDecision({ path, passkeys: 1, totpEnabled: false, ...none })).toBe(
        "factor_required",
      );
      expect(memberFactorRouteDecision({ path, passkeys: 0, totpEnabled: true, ...none })).toBe(
        "factor_required",
      );
      expect(memberFactorRouteDecision({ path, passkeys: 2, totpEnabled: true, ...proved })).toBe(
        "allow",
      );
    }
  });

  it("finishing an authenticator enrolment from a session that proved nothing is refused once a passkey exists", () => {
    // The planted-enrolment path: /two-factor/enable while the account had no factor, confirmed later.
    for (const path of MEMBER_ENROLMENT_FINISH_PATHS) {
      expect(memberFactorRouteDecision({ path, passkeys: 1, totpEnabled: false, ...none })).toBe(
        "factor_required",
      );
      expect(
        memberFactorRouteDecision({
          path,
          passkeys: 1,
          totpEnabled: false,
          sessionFactor: "passkey",
          impersonated: true,
        }),
      ).toBe("factor_required");
      expect(memberFactorRouteDecision({ path, passkeys: 1, totpEnabled: false, ...proved })).toBe(
        "allow",
      );
      // No factor at all: confirming the first authenticator is the member's first enrolment.
      expect(memberFactorRouteDecision({ path, passkeys: 0, totpEnabled: false, ...none })).toBe(
        "allow",
      );
      // Two-step already on: the code only checks a factor the account has, nothing is added.
      expect(memberFactorRouteDecision({ path, passkeys: 1, totpEnabled: true, ...none })).toBe(
        "allow",
      );
    }
  });

  it("leaves every other route alone", () => {
    for (const path of ["/passkey/verify-authentication", "/two-factor/verify-backup-code", null])
      expect(memberFactorRouteDecision({ path, passkeys: 3, totpEnabled: true, ...none })).toBe(
        "allow",
      );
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

describe("the enrolment-finishing routes", () => {
  it("are guarded but are not factor-bound routes", () => {
    expect(MEMBER_ENROLMENT_FINISH_PATHS).toEqual([
      "/two-factor/verify-totp",
      "/two-factor/verify-otp",
    ]);
    for (const p of MEMBER_ENROLMENT_FINISH_PATHS) {
      expect(isMemberEnrolmentFinishPath(p)).toBe(true);
      expect(isMemberFactorGuardedPath(p)).toBe(true);
      expect(isMemberFactorBoundPath(p)).toBe(false);
    }
    for (const p of MEMBER_FACTOR_BOUND_PATHS) expect(isMemberFactorGuardedPath(p)).toBe(true);
    for (const p of ["/two-factor/verify-backup-code", "/passkey/verify-authentication", "", null])
      expect(isMemberFactorGuardedPath(p)).toBe(false);
  });
});
