import { describe, expect, it } from "vitest";

import {
  FOUNDING_OFFERS,
  foundingOffer,
  isFoundingOfferKey,
  offeredPeriodMinor,
  offerMonthlyPrice,
} from "./founding-offers";
import { ACADEMY_PLANS } from "./academy-plans";

describe("founding offers (L13)", () => {
  const offer = FOUNDING_OFFERS.founding_2026;

  it("is Pro at AED 249 a month, below the list price, locked 12 months", () => {
    expect(offer).toEqual({
      plan: "pro",
      currency: "AED",
      monthlyPriceMinor: 24_900,
      lockMonths: 12,
    });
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

  it("charges a year as ten months for twelve, rounded down to a whole dirham a month", () => {
    // 249 × 10 / 12 = 207.5 → AED 207 a month → AED 2,484 a year (the price-book rule).
    expect(offeredPeriodMinor(offer, "pro", "year", "AED")).toBe(248_400);
    expect(Number.isInteger(offeredPeriodMinor(offer, "pro", "year", "AED"))).toBe(true);
  });
});
