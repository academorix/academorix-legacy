import { describe, expect, it } from "vitest";

import {
  bookingPolicy,
  bookingPolicyFromSettings,
  DEFAULT_BOOKING_POLICY,
  fundingInvoiceMoment,
} from "./booking-policy";

describe("bookingPolicy", () => {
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
      academyCancel: "refund",
    });
    expect(p).toMatchObject({
      cancelWindowHours: 0,
      lateCancel: "release",
      academyCancel: "refund",
    });
    expect(p.holdMinutes).toBe(10);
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
