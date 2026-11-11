import { describe, expect, it } from "vitest";

import {
  FOUNDING_OFFERS,
  foundingOffer,
  isFoundingOfferKey,
  offerActive,
  offeredPeriodMinor,
  offerGrantRefusal,
  offerLockedUntil,
  offerMonthlyPrice,
} from "./founding-offers";
import { ACADEMY_PLANS } from "./academy-plans";

describe("founding offers (L13)", () => {
  const offer = FOUNDING_OFFERS.founding_2026;

  it("is Pro at AED 249 a month, below the list price, locked 12 months, 10 grants to 2026", () => {
    expect(offer).toMatchObject({
      plan: "pro",
      currency: "AED",
      monthlyPriceMinor: 24_900,
      lockMonths: 12,
      maxGrants: 10,
    });
    expect(new Date(offer.grantableUntil).toISOString()).toBe("2026-12-31T19:59:59.999Z");
    expect(offer.monthlyPriceMinor).toBeLessThan(ACADEMY_PLANS.pro.monthlyPriceMinor);
    expect(offerMonthlyPrice(offer)).toEqual({ amountMinor: 24_900, currency: "AED" });
  });

  it("knows its keys and nothing else", () => {
    expect(isFoundingOfferKey("founding_2026")).toBe(true);
    for (const k of ["", "pro", "FOUNDING_2026", "constructor", "__proto__", null, 249])
      expect(isFoundingOfferKey(k)).toBe(false);
    expect(foundingOffer("retired_offer")).toBeNull();
    expect(foundingOffer(null)).toBeNull();
  });

  it("prices only its own plan, in its own currency", () => {
    expect(offeredPeriodMinor(offer, "pro", "month", "AED")).toBe(24_900);
    expect(offeredPeriodMinor(offer, "pro", "month", "aed")).toBe(24_900);
    expect(offeredPeriodMinor(offer, "starter", "month", "AED")).toBeNull();
    expect(offeredPeriodMinor(offer, "business", "year", "AED")).toBeNull();
    expect(offeredPeriodMinor(offer, "pro", "month", "SAR")).toBeNull();
    expect(offeredPeriodMinor(null, "pro", "month", "AED")).toBeNull();
  });

  it("charges a year as 12 times the monthly offer (no two months free on top)", () => {
    expect(offeredPeriodMinor(offer, "pro", "year", "AED")).toBe(298_800);
  });

  it("is active only inside the lock, from the day it was granted", () => {
    const granted = new Date("2026-11-15T10:00:00Z");
    expect(offerLockedUntil(offer, granted).toISOString()).toBe("2027-11-15T10:00:00.000Z");
    expect(offerActive(offer, granted, new Date("2026-11-15T10:00:00Z"))).toBe(true);
    expect(offerActive(offer, granted, new Date("2027-11-15T09:59:59Z"))).toBe(true);
    expect(offerActive(offer, granted, new Date("2027-11-15T10:00:00Z"))).toBe(false);
    expect(offerActive(offer, granted, new Date("2028-03-01T00:00:00Z"))).toBe(false);
    expect(offerActive(offer, null, new Date("2026-11-16T00:00:00Z"))).toBe(false);
    expect(offerActive(null, granted, new Date("2026-11-16T00:00:00Z"))).toBe(false);
    // A grant on the 31st ends on the last day of a shorter month.
    const short = { ...offer, lockMonths: 1 };
    expect(offerLockedUntil(short, new Date("2027-01-31T08:00:00Z")).toISOString()).toBe(
      "2027-02-28T08:00:00.000Z",
    );
  });

  it("is granted only before the deadline and below the cap", () => {
    const before = new Date("2026-12-31T19:59:59.000Z");
    const after = new Date("2026-12-31T20:00:00.000Z");
    expect(offerGrantRefusal("founding_2026", 0, before)).toBeNull();
    expect(offerGrantRefusal("founding_2026", 9, before)).toBeNull();
    expect(offerGrantRefusal("founding_2026", 10, before)).toBe("offer_full");
    expect(offerGrantRefusal("founding_2026", 0, after)).toBe("offer_closed");
    expect(offerGrantRefusal("nope", 0, before)).toBe("unknown_offer");
  });
});
