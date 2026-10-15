import { describe, expect, it } from "vitest";

import { emailRuleFor } from "./auth-rate-limit";
import { isE164 } from "./phone-verify";

describe("phone sign-in", () => {
  it("accepts only E.164 numbers", () => {
    expect(isE164("+97333123456")).toBe(true);
    expect(isE164("0097333123456")).toBe(false);
    expect(isE164("+0123456789")).toBe(false);
    expect(isE164("33123456")).toBe(false);
  });

  it("rate-limits the OTP routes per number", () => {
    expect(emailRuleFor("/auth/phone-number/send-otp")?.bucket).toBe("auth-phone-send");
    expect(emailRuleFor("/auth/phone-number/verify")?.bucket).toBe("auth-phone-verify");
  });
});
