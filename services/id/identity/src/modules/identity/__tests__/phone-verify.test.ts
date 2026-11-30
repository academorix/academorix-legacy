import { describe, expect, it, vi } from "vitest";

import { emailRuleFor } from "../services/auth-rate-limit.service";
import { checkPhoneCode, isE164, startPhoneCode } from "../services/phone-verify.service";

vi.mock("../services/secrets.service", () => ({
  twilioVerify: () => ({ accountSid: "AC_test", authToken: "tok_test", serviceSid: "VA_test" }),
}));

const reply = (ok: boolean, body: object = {}) =>
  ({ ok, json: async () => body }) as unknown as Response;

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

  it("rate-limits password sign-in by number", () => {
    expect(emailRuleFor("/auth/sign-in/phone-number")?.bucket).toBe("auth-signin-phone");
  });

  it("tries SMS when WhatsApp is refused", async () => {
    const f = vi.fn().mockResolvedValueOnce(reply(false)).mockResolvedValueOnce(reply(true));
    await startPhoneCode("+97333123456", f as unknown as typeof fetch);
    const channels = f.mock.calls.map((c) => (c[1].body as URLSearchParams).get("Channel"));
    expect(channels).toEqual(["whatsapp", "sms"]);
  });

  it("throws when both channels are refused", async () => {
    const f = vi.fn().mockResolvedValue(reply(false));
    await expect(startPhoneCode("+97333123456", f as unknown as typeof fetch)).rejects.toThrow();
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("approves only an ok response with status approved", async () => {
    const check = (r: Response) =>
      checkPhoneCode("+97333123456", "123456", (async () => r) as unknown as typeof fetch);
    expect(await check(reply(true, { status: "approved" }))).toBe(true);
    expect(await check(reply(true, { status: "pending" }))).toBe(false);
    expect(await check(reply(false, {}))).toBe(false);
  });
});
