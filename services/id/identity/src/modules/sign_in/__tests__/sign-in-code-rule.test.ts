import { emailOTP } from "better-auth/plugins";
import { describe, expect, it } from "vitest";

import { AUTH_EMAIL_LIMITS, emailRuleFor } from "../../identity/services/auth-rate-limit.service";
import {
  CODE_SIGN_IN_PATH,
  CODE_TRIES_PER_BROWSER,
  codeIdentifier,
  codeTryKey,
  DISABLED_CODE_PATHS,
  INVALID_CODE,
  isCodeStateError,
  MAGIC_LINK_VERIFY_PATH,
  retiredBySignIn,
  SIGN_IN_CODE_LENGTH,
  SIGN_IN_CODE_TRIES,
  SIGN_IN_CODE_TTL_SECONDS,
} from "../functions/sign-in-code-rule.function";

describe("sign-in code rule", () => {
  it("is six digits, ten minutes, five wrong tries (owner decision, R1-07)", () => {
    expect(SIGN_IN_CODE_LENGTH).toBe(6);
    expect(SIGN_IN_CODE_TTL_SECONDS).toBe(600);
    expect(SIGN_IN_CODE_TRIES).toBe(5);
  });

  it("keys a code by the lower-cased address, in Better Auth's own identifier shape", () => {
    expect(codeIdentifier(" Layla@Example.TEST ")).toBe("sign-in-otp-layla@example.test");
  });

  it("disables every route of the installed email-code plugin except sign-in", () => {
    const plugin = emailOTP({ sendVerificationOTP: async () => {} });
    const routes = Object.values(plugin.endpoints as Record<string, { path?: string }>)
      .map((e) => e.path)
      .filter((p): p is string => typeof p === "string");
    expect(routes).toContain(CODE_SIGN_IN_PATH);
    // A route added by a newer plugin version fails here until it is judged and listed.
    expect(routes.filter((p) => p !== CODE_SIGN_IN_PATH).sort()).toEqual(
      [...DISABLED_CODE_PATHS].sort(),
    );
    expect(DISABLED_CODE_PATHS).not.toContain(CODE_SIGN_IN_PATH);
  });

  it("a code sign-in retires the links; a link retires nothing (a mail scanner may open it)", () => {
    expect(retiredBySignIn(CODE_SIGN_IN_PATH)).toBe("links");
    // The lead's decision (18 Nov): opening a link must not delete the typed code.
    expect(retiredBySignIn(MAGIC_LINK_VERIFY_PATH)).toBeNull();
    for (const p of [
      "/sign-in/email",
      "/sign-in/magic-link",
      "/passkey/verify-authentication",
      "",
      null,
      undefined,
    ])
      expect(retiredBySignIn(p)).toBeNull();
  });

  it("folds only the answers that exist for an address holding a code into the one invalid answer", () => {
    expect(INVALID_CODE).toEqual({ code: "INVALID_OTP", message: "Invalid OTP" });
    expect(isCodeStateError("OTP_EXPIRED")).toBe(true);
    expect(isCodeStateError("TOO_MANY_ATTEMPTS")).toBe(true);
    for (const c of ["INVALID_OTP", "INVALID_EMAIL", undefined, null, ""])
      expect(isCodeStateError(c)).toBe(false);
  });

  it("counts tries per browser-bound code, never per address (CN-7)", () => {
    // Junk codes posted for an address must never lock that address out: no per-address rule on the code route.
    expect(Object.keys(AUTH_EMAIL_LIMITS)).not.toContain(CODE_SIGN_IN_PATH);
    expect(emailRuleFor(`/auth${CODE_SIGN_IN_PATH}`)).toBeNull();
    expect(Object.values(AUTH_EMAIL_LIMITS).map((r) => r.bucket)).not.toContain(
      CODE_TRIES_PER_BROWSER.bucket,
    );
    expect(CODE_TRIES_PER_BROWSER).toEqual({
      bucket: "auth-code-browser",
      max: 10,
      windowMs: 15 * 60_000,
    });
    // One counter per (address, asking browser): another browser's tries never share it.
    expect(codeTryKey(" Layla@Example.TEST ", "b1")).toBe("layla@example.test|b1");
    expect(codeTryKey("layla@example.test", "b1")).not.toBe(codeTryKey("layla@example.test", "b2"));
  });
});
