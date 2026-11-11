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
  offerPriceFor,
} from "./founding-offers";
import { ACADEMY_PLANS } from "./academy-plans";
import { currencyExponent } from "./billing";
import { PRICE_BOOK_VERSIONS } from "./price-books";

describe("founding offers (L13)", () => {
  const offer = FOUNDING_OFFERS.founding_2026;

  it("is Pro at AED 249 a month, below the list price, locked 12 months, 10 grants to 2026", () => {
    expect(offer).toMatchObject({ plan: "pro", lockMonths: 12, maxGrants: 10 });
    expect(offer.prices[0]).toEqual({ book: "high", currency: "AED", monthlyPriceMinor: 24_900 });
    expect(new Date(offer.grantableUntil).toISOString()).toBe("2026-12-31T19:59:59.999Z");
    expect(offer.prices[0]!.monthlyPriceMinor).toBeLessThan(ACADEMY_PLANS.pro.monthlyPriceMinor);
    expect(offerMonthlyPrice(offer.prices[0]!)).toEqual({ amountMinor: 24_900, currency: "AED" });
    for (const p of offer.prices) expect(Number.isInteger(p.monthlyPriceMinor)).toBe(true);
  });

  it("knows its keys and nothing else", () => {
    expect(isFoundingOfferKey("founding_2026")).toBe(true);
    for (const k of ["", "pro", "FOUNDING_2026", "constructor", "__proto__", null, 249])
      expect(isFoundingOfferKey(k)).toBe(false);
    expect(foundingOffer("retired_offer")).toBeNull();
    expect(foundingOffer(null)).toBeNull();
  });

  it("prices only its own plan, and only in a market with a founding price", () => {
    const aed = { book: "high" as const, currency: "AED" };
    expect(offeredPeriodMinor(offer, "pro", "month", aed)).toBe(24_900);
    expect(offeredPeriodMinor(offer, "pro", "month", { ...aed, currency: "aed" })).toBe(24_900);
    expect(offeredPeriodMinor(offer, "starter", "month", aed)).toBeNull();
    expect(offeredPeriodMinor(offer, "business", "year", aed)).toBeNull();
    // A currency with no founding price in that book: list price.
    expect(offeredPeriodMinor(offer, "pro", "month", { book: "high", currency: "EUR" })).toBeNull();
    // The book must match too, not only the currency.
    expect(offeredPeriodMinor(offer, "pro", "month", { book: "low", currency: "AED" })).toBeNull();
    expect(offeredPeriodMinor(null, "pro", "month", aed)).toBeNull();
    expect(offerPriceFor(offer, aed)?.monthlyPriceMinor).toBe(24_900);
    expect(offerPriceFor(offer, { book: "low", currency: "AED" })).toBeNull();
  });

  // One test per book: the catalogue's literal equals the owner's rule applied to the current
  // Pro list price, in integers (round half up to a whole unit, then 9-ending where the book is).
  const NINE_ENDING = new Set(["AED", "SAR", "QAR", "EGP"]);
  const pro = (book: "high" | "low", currency: string) =>
    PRICE_BOOK_VERSIONS.at(-1)!.books[book][currency]!.pro!;
  it.each([
    ["high", "AED", 24_900, 298_800],
    ["high", "SAR", 24_900, 298_800],
    ["high", "QAR", 24_900, 298_800],
    ["high", "KWD", 21_000, 252_000],
    ["high", "BHD", 26_000, 312_000],
    ["high", "OMR", 26_000, 312_000],
    ["low", "USD", 2_500, 30_000],
    ["low", "EGP", 124_900, 1_498_800],
  ] as const)("%s %s: founding monthly %i, yearly %i", (book, currency, monthly, yearly) => {
    const unit = 10 ** currencyExponent(currency);
    const listMajor = pro(book, currency) / unit;
    expect(Number.isInteger(listMajor)).toBe(true);
    let major = Math.floor((listMajor * 249 * 2 + 449) / (449 * 2));
    if (NINE_ENDING.has(currency)) while (major % 10 !== 9) major += 1;
    expect(major * unit).toBe(monthly);
    const market = { book, currency };
    expect(offerPriceFor(offer, market)?.monthlyPriceMinor).toBe(monthly);
    expect(offeredPeriodMinor(offer, "pro", "month", market)).toBe(monthly);
    expect(offeredPeriodMinor(offer, "pro", "year", market)).toBe(yearly);
    expect(monthly).toBeLessThan(pro(book, currency));
  });

  it("has exactly one entry per authored book and currency", () => {
    const authored = Object.entries(PRICE_BOOK_VERSIONS.at(-1)!.books).flatMap(([b, cs]) =>
      Object.keys(cs).map((c) => `${b}:${c}`),
    );
    expect(offer.prices.map((p) => `${p.book}:${p.currency}`).sort()).toEqual(authored.sort());
  });

  it("charges a year as 12 times the monthly offer (no two months free on top)", () => {
    expect(offeredPeriodMinor(offer, "pro", "year", { book: "high", currency: "AED" })).toBe(
      298_800,
    );
  });

  it("is active only inside the lock, from the day it was granted", () => {
    const granted = new Date("2026-11-15T10:00:00Z");
    expect(offerLockedUntil(offer, granted).toISOString()).toBe("2027-11-15T10:00:00.000Z");
    // A raw SQL read hands timestamptz back as text: the same answer, never a TypeError.
    expect(offerLockedUntil(offer, granted.toISOString()).toISOString()).toBe(
      "2027-11-15T10:00:00.000Z",
    );
    expect(offerActive(offer, granted.toISOString(), granted)).toBe(true);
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
