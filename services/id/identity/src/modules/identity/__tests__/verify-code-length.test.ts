import { afterEach, describe, expect, it, vi } from "vitest";

import { withCodeLength } from "../functions/phone-code-length-plugin.function";
import {
  _resetPhoneCodeLength,
  DEFAULT_PHONE_CODE_LENGTH,
  parseCodeLength,
  phoneCodeLength,
  readVerifyCodeLength,
} from "../services/phone-verify.service";
import { codeLengthStatus } from "../actions/verify-code-length.action";

vi.mock("../services/secrets.service", () => ({
  twilioVerify: () => ({ accountSid: "AC_test", authToken: "tok_test", serviceSid: "VA_test" }),
}));
vi.mock("#lib/provider-mode", () => ({ fakeProviders: () => false }));

const reply = (ok: boolean, body: unknown = {}) =>
  ({ ok, json: async () => body }) as unknown as Response;

afterEach(() => _resetPhoneCodeLength());

describe("SMS Verify code length (ACA-721)", () => {
  it("reads code_length only as 4 to 10 whole digits", () => {
    expect(parseCodeLength({ code_length: 6 })).toBe(6);
    expect(parseCodeLength({ code_length: 4 })).toBe(4);
    expect(parseCodeLength({ code_length: 10 })).toBe(10);
    for (const body of [null, {}, { code_length: "6" }, { code_length: 3 }, { code_length: 11 }])
      expect(parseCodeLength(body)).toBeNull();
  });

  it("asks the Verify service itself and keeps the length it read", async () => {
    const f = vi.fn(async () => reply(true, { sid: "VA_test", code_length: 8 }));
    expect(phoneCodeLength()).toBe(DEFAULT_PHONE_CODE_LENGTH);
    await expect(readVerifyCodeLength(f as unknown as typeof fetch)).resolves.toBe(8);
    expect(f).toHaveBeenCalledWith(
      "https://verify.twilio.com/v2/Services/VA_test",
      expect.objectContaining({ method: "GET" }),
    );
    expect(phoneCodeLength()).toBe(8);
  });

  it("keeps six when the read fails or the answer holds no length", async () => {
    const failed = vi.fn(async () => reply(false));
    await expect(readVerifyCodeLength(failed as unknown as typeof fetch)).resolves.toBeNull();
    const empty = vi.fn(async () => reply(true, {}));
    await expect(readVerifyCodeLength(empty as unknown as typeof fetch)).resolves.toBeNull();
    const thrown = vi.fn(async () => {
      throw new Error("offline");
    });
    await expect(readVerifyCodeLength(thrown as unknown as typeof fetch)).resolves.toBeNull();
    expect(phoneCodeLength()).toBe(DEFAULT_PHONE_CODE_LENGTH);
  });

  it("reports a mismatch, a match and nothing read yet for the Ops health page", () => {
    const at = "2026-11-27T10:00:00.000Z";
    expect(codeLengthStatus({ codeLength: 6, checkedAt: at }, 6)).toEqual({
      codeLength: 6,
      expected: 6,
      matches: true,
      announced: 6,
      checkedAt: at,
    });
    expect(codeLengthStatus({ codeLength: 4, checkedAt: at }, 4)).toMatchObject({
      matches: false,
      announced: 4,
    });
    expect(codeLengthStatus(null, 6)).toEqual({
      codeLength: null,
      expected: 6,
      matches: null,
      announced: 6,
      checkedAt: null,
    });
  });

  it("adds codeLength to a successful send-otp answer only", () => {
    expect(withCodeLength({ message: "code sent" }, 6)).toEqual({
      message: "code sent",
      codeLength: 6,
    });
    expect(withCodeLength(null, 6)).toBeUndefined();
    expect(withCodeLength(new Error("boom"), 6)).toBeUndefined();
    expect(withCodeLength({ status: 429, body: {} }, 6)).toBeUndefined();
  });
});
