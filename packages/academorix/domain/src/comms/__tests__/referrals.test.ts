import { describe, expect, it } from "vitest";

import {
  REFERRAL_DEFAULTS,
  generateReferralCode,
  normalizeReferralCode,
  qualifiesOn,
  referralBlocker,
  validateReferralProgramme,
} from "../referrals";

const on = { ...REFERRAL_DEFAULTS, enabled: true };

describe("referral codes", () => {
  it("normalises case, spaces and dashes", () => {
    expect(normalizeReferralCode(" abcd-efgh ")).toBe("ABCDEFGH");
  });
  it("rejects ambiguous characters and wrong lengths", () => {
    expect(normalizeReferralCode("ABCDEFG0")).toBeNull();
    expect(normalizeReferralCode("ABC")).toBeNull();
    expect(normalizeReferralCode(null)).toBeNull();
  });
  it("generates codes that normalise to themselves", () => {
    const c = generateReferralCode((n) => new Uint8Array(n).map((_, i) => i * 37));
    expect(c).toHaveLength(8);
    expect(normalizeReferralCode(c)).toBe(c);
  });
});

describe("referralBlocker", () => {
  const base = {
    programme: on,
    referrerUserId: "usr_a",
    refereeUserIds: ["usr_b"],
    alreadyReferred: false,
  };
  it("allows a new family", () => expect(referralBlocker(base)).toBeNull());
  it("is off when the programme is off", () =>
    expect(referralBlocker({ ...base, programme: REFERRAL_DEFAULTS })).toBe("disabled"));
  it("refuses an unknown code", () =>
    expect(referralBlocker({ ...base, referrerUserId: null })).toBe("unknown_code"));
  it("refuses referring yourself", () =>
    expect(referralBlocker({ ...base, refereeUserIds: ["usr_a"] })).toBe("self"));
  it("counts a family once", () =>
    expect(referralBlocker({ ...base, alreadyReferred: true })).toBe("already_referred"));
});

describe("qualification", () => {
  it("waits for the first payment by default", () => {
    expect(qualifiesOn("first_payment", "registration")).toBe(false);
    expect(qualifiesOn("first_payment", "payment")).toBe(true);
  });
  it("counts at registration when chosen", () =>
    expect(qualifiesOn("registration", "registration")).toBe(true));
  it("bounds the reward", () => {
    expect(validateReferralProgramme({ rewardMonths: 0 })).not.toBeNull();
    expect(validateReferralProgramme({ rewardMonths: 4 })).not.toBeNull();
    expect(validateReferralProgramme({ rewardMonths: 1, qualify: "registration" })).toBeNull();
  });
});
