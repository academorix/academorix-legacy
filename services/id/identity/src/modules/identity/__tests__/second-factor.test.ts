import { describe, expect, it } from "vitest";

import { asSecondFactor, secondFactorForPath } from "../functions/second-factor.function";

describe("second factor of a sign-in (spec 044; operator console 046 5.3)", () => {
  it("only the TOTP, backup-code and passkey endpoints record a factor", () => {
    expect(secondFactorForPath("/two-factor/verify-totp")).toBe("totp");
    expect(secondFactorForPath("/two-factor/verify-backup-code")).toBe("backup_code");
    expect(secondFactorForPath("/passkey/verify-authentication")).toBe("passkey");
  });

  it("every other way in records none", () => {
    for (const path of [
      "/sign-in/email",
      "/sign-in/social",
      "/magic-link/verify",
      "/sign-in/email-otp",
      "/sign-in/magic-link",
      "/operator-sign-in/link",
      "/operator-sign-in/code",
      "/sign-up/email",
      "/verify-email",
      "/two-factor/enable",
      "/two-factor/disable",
      "/two-factor/verify-otp",
      "/two-factor/verify-totp/",
      // ACA-2770: a trusted device skips the sign-in's second step and proves no factor (T3).
      "/trusted-device/sign-in",
      "constructor",
      "__proto__",
      "",
      null,
      undefined,
    ])
      expect(secondFactorForPath(path)).toBeNull();
  });

  it("reads a stored value back strictly", () => {
    expect(asSecondFactor("passkey")).toBe("passkey");
    expect(asSecondFactor("TOTP")).toBeNull();
    expect(asSecondFactor("otp")).toBeNull();
    expect(asSecondFactor(true)).toBeNull();
    expect(asSecondFactor(null)).toBeNull();
  });
});
