import { describe, expect, it } from "vitest";

import {
  academyCancelOutcome,
  bookingPolicy,
  bookingPolicyFromSettings,
  DEFAULT_BOOKING_POLICY,
  fundingInvoiceMoment,
} from "../booking-policy";

describe("bookingPolicy", () => {
  it("E.8: the owner defaults of 2026-10-18 (24 h, 10 min, 90 days, no override, review, block)", () => {
    expect(DEFAULT_BOOKING_POLICY).toMatchObject({
      cancelWindowHours: 24,
      holdMinutes: 10,
      creditExpiryDays: 90,
      parentOverride: false,
      extrasMode: "review",
      paygUnpaid: "block",
    });
  });

  it("keeps the base for missing or out-of-range terms", () => {
    expect(bookingPolicy({})).toEqual(DEFAULT_BOOKING_POLICY);
    expect(
      bookingPolicy({ cancelWindowHours: -1, holdMinutes: 1.5, extrasMode: "loose", noShow: 3 }),
    ).toEqual(DEFAULT_BOOKING_POLICY);
  });

  it("applies valid terms over the base", () => {
    const p = bookingPolicy({
      cancelWindowHours: 0,
      lateCancel: "release",
      academyCancel: "release",
    });
    expect(p).toMatchObject({
      cancelWindowHours: 0,
      lateCancel: "release",
      academyCancel: "release",
    });
    expect(p.holdMinutes).toBe(10);
  });

  it("has no refund option for an academy cancel (ACA-2201); an old stored one reads as release", () => {
    // A version stored before the option went behaved as `release` (units back, money back, no
    // make-up lot): it must not fall back to the base's make-up.
    expect(bookingPolicy({ academyCancel: "refund" }).academyCancel).toBe("release");
    expect(
      bookingPolicy(
        { academyCancel: "refund" },
        { ...DEFAULT_BOOKING_POLICY, academyCancel: "make_up" },
      ).academyCancel,
    ).toBe("release");
    // The outcome carries no money switch: money is not a policy choice.
    expect(Object.keys(academyCancelOutcome(DEFAULT_BOOKING_POLICY)).sort()).toEqual([
      "makeUp",
      "release",
    ]);
  });
});

describe("bookingPolicyFromSettings", () => {
  it("maps the settings keys and falls back to the owner defaults", () => {
    const values: Record<string, unknown> = {
      "booking.cancelWindowHours": 48,
      "funding.parentOverride": true,
      "payg.unpaid": "permit",
      "credits.expiryDays": 9999,
    };
    expect(bookingPolicyFromSettings((k) => values[k])).toEqual({
      ...DEFAULT_BOOKING_POLICY,
      cancelWindowHours: 48,
      parentOverride: true,
      paygUnpaid: "permit",
    });
  });
});

describe("billing day 1: desk pay as you go", () => {
  it("a desk booking's collection decides the invoice moment; a family booking follows the policy", () => {
    const online = { ...DEFAULT_BOOKING_POLICY, paygMode: "online" as const };
    expect(fundingInvoiceMoment(online, "arrival")).toBe("attendance");
    expect(fundingInvoiceMoment(DEFAULT_BOOKING_POLICY, "desk")).toBe("booking");
    expect(fundingInvoiceMoment(online, null)).toBe("booking");
    expect(fundingInvoiceMoment(DEFAULT_BOOKING_POLICY, undefined)).toBe("attendance");
  });
});
