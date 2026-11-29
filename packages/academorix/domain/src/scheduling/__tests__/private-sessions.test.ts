import { describe, expect, it } from "vitest";

import {
  ownShare,
  priceSeenMatches,
  privateCancelWindow,
  privateSessionPrice,
  privateSessionShare,
  privateSlotCandidates,
} from "../private-sessions";

const start = new Date("2026-11-02T16:00:00Z");
const at = (iso: string) => new Date(iso);

describe("privateCancelWindow", () => {
  it("is free well before the cutoff", () => {
    expect(privateCancelWindow(start, at("2026-11-01T09:00:00Z"), 24)).toBe("free");
  });
  it("is still free exactly at the cutoff (window edge)", () => {
    expect(privateCancelWindow(start, at("2026-11-01T16:00:00Z"), 24)).toBe("free");
  });
  it("is late one millisecond after the cutoff (window edge)", () => {
    expect(privateCancelWindow(start, at("2026-11-01T16:00:00.001Z"), 24)).toBe("late");
  });
  it("is late just before the start", () => {
    expect(privateCancelWindow(start, at("2026-11-02T15:59:59.999Z"), 24)).toBe("late");
  });
  it("has started at the start instant", () => {
    expect(privateCancelWindow(start, start, 24)).toBe("started");
  });
  it("treats 0 hours as free right up to the start", () => {
    expect(privateCancelWindow(start, at("2026-11-02T15:59:59Z"), 0)).toBe("free");
  });
});

describe("privateSlotCandidates", () => {
  // 2026-11-02 is a Monday; Dubai is UTC+4.
  const monday = [{ weekday: 1, from: "16:00", to: "17:30" }];
  it("lists the starts that fit the window, in the academy's zone, earliest first", () => {
    expect(
      privateSlotCandidates(monday, 60, at("2026-11-02T08:10:00Z"), "Asia/Dubai", { days: 1 }),
    ).toEqual(["2026-11-02T12:00:00.000Z", "2026-11-02T12:30:00.000Z"]);
  });
  it("skips starts already past and respects the limit", () => {
    expect(
      privateSlotCandidates(monday, 30, at("2026-11-02T12:10:00Z"), "Asia/Dubai", {
        days: 1,
        limit: 1,
      }),
    ).toEqual(["2026-11-02T12:30:00.000Z"]);
  });
  it("is empty without windows", () => {
    expect(privateSlotCandidates([], 60, start, "Asia/Dubai")).toEqual([]);
  });
});

describe("ownShare (the family's own price of a proposal)", () => {
  const rate = { amountMinor: 20_000, currency: "AED" };
  const one = privateSessionPrice(rate, 60, 1);
  const two = privateSessionPrice(rate, 60, 2);
  const pair = [
    { id: "ath_1", payerUserId: "usr_a" },
    { id: "ath_2", payerUserId: "usr_b" },
  ];

  it("a one-to-one session is the whole price for its payer", () => {
    expect(
      ownShare({
        price: one,
        athletes: [{ id: "ath_1", payerUserId: "usr_a" }],
        callerUserId: "usr_a",
      }),
    ).toEqual({ amountMinor: 20_000, currency: "AED" });
  });

  it("a small group splits the price between its athletes, one share per family", () => {
    expect(two.amountMinor).toBe(30_000);
    expect(ownShare({ price: two, athletes: pair, callerUserId: "usr_a" })).toEqual({
      amountMinor: 15_000,
      currency: "AED",
    });
    expect(ownShare({ price: two, athletes: pair, callerUserId: "usr_b" })).toEqual({
      amountMinor: 15_000,
      currency: "AED",
    });
  });

  it("a payer of two athletes in the group pays both shares", () => {
    const both = pair.map((x) => ({ ...x, payerUserId: "usr_a" }));
    expect(ownShare({ price: two, athletes: both, callerUserId: "usr_a" })).toEqual({
      amountMinor: 30_000,
      currency: "AED",
    });
  });

  it("uses the same rounding as the orders (an odd quote rounds each share, as placed)", () => {
    const odd = { amountMinor: 10_001, currency: "AED" };
    const share = privateSessionShare(odd, 2);
    expect(share.amountMinor).toBe(5_001);
    expect(ownShare({ price: odd, athletes: pair, callerUserId: "usr_a" })).toEqual(share);
  });

  it("is null for someone who pays for none of the athletes, and for an athlete with no payer", () => {
    expect(ownShare({ price: two, athletes: pair, callerUserId: "usr_c" })).toBeNull();
    expect(
      ownShare({
        price: one,
        athletes: [{ id: "ath_1", payerUserId: null }],
        callerUserId: "usr_a",
      }),
    ).toBeNull();
  });

  it("is null for a free session and for no athletes", () => {
    expect(ownShare({ price: null, athletes: pair, callerUserId: "usr_a" })).toBeNull();
    expect(
      ownShare({
        price: { amountMinor: 0, currency: "AED" },
        athletes: pair,
        callerUserId: "usr_a",
      }),
    ).toBeNull();
    expect(ownShare({ price: one, athletes: [], callerUserId: "usr_a" })).toBeNull();
  });
});

describe("priceSeenMatches", () => {
  const own = { amountMinor: 15_000, currency: "AED" };
  it("matches the same amount in the same currency", () => {
    expect(priceSeenMatches(own, { amountMinor: 15_000, currency: "AED" })).toBe(true);
  });
  it("refuses a different amount, by one minor unit too", () => {
    expect(priceSeenMatches(own, { amountMinor: 15_001, currency: "AED" })).toBe(false);
    expect(priceSeenMatches(own, { amountMinor: 14_999, currency: "AED" })).toBe(false);
  });
  it("refuses a different currency", () => {
    expect(priceSeenMatches(own, { amountMinor: 15_000, currency: "SAR" })).toBe(false);
  });
  it("refuses a price shown when the caller now has none", () => {
    expect(priceSeenMatches(null, { amountMinor: 15_000, currency: "AED" })).toBe(false);
  });
});
