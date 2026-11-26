import { describe, expect, it } from "vitest";

import {
  isMemberFactorBoundPath,
  MEMBER_FACTOR_BOUND_PATHS,
  memberFactorDecision,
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
