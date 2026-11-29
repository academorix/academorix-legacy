import { describe, expect, it } from "vitest";

import {
  SIGNUP_CLAIM_TTL_MS,
  SIGNUP_STATUS_POLL_MS,
  signupClaimExpired,
  signupStatusPollInterval,
} from "../signup";

describe("sign-up status polling", () => {
  const issued = 1_000_000;

  it("polls every 4 seconds while the address is not verified", () => {
    expect(SIGNUP_STATUS_POLL_MS).toBe(4_000);
    expect(signupStatusPollInterval(undefined, issued, issued)).toBe(4_000);
    expect(signupStatusPollInterval({ verified: false }, issued, issued + 60_000)).toBe(4_000);
  });

  it("stops once verified", () => {
    expect(signupStatusPollInterval({ verified: true }, issued, issued + 1)).toBe(false);
  });

  it("stops after 30 minutes, or without an issue time", () => {
    expect(SIGNUP_CLAIM_TTL_MS).toBe(30 * 60_000);
    expect(signupClaimExpired(issued, issued + SIGNUP_CLAIM_TTL_MS - 1)).toBe(false);
    expect(signupClaimExpired(issued, issued + SIGNUP_CLAIM_TTL_MS)).toBe(true);
    expect(
      signupStatusPollInterval({ verified: false }, issued, issued + SIGNUP_CLAIM_TTL_MS),
    ).toBe(false);
    expect(signupStatusPollInterval(undefined, null, issued)).toBe(false);
  });
});
