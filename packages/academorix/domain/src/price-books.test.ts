import { describe, expect, it } from "vitest";

import { academyPlanPeriodPriceMinor } from "./academy-plans";
import { currencyExponent } from "./billing";
import {
  LOW_TIER_COUNTRIES,
  PRICE_BOOK_VERSIONS,
  evidenceBooks,
  quoteOnBook,
  resolveChargeBook,
  priceBookForCountry,
  priceBookVersionAt,
  priceQuote,
  quotedPeriodMinor,
} from "./price-books";

const now = new Date("2026-10-17T00:00:00Z");

describe("price books", () => {
  it("maps markets to books; unknown countries use the default", () => {
    expect(priceBookForCountry("ae")).toBe("high");
    expect(priceBookForCountry("EG")).toBe("low");
    expect(priceBookForCountry("FR")).toBe("high");
    expect(priceBookForCountry(null)).toBe("high");
  });

  it("quotes the local currency where authored, else the book's first", () => {
    expect(priceQuote("SA", now)).toEqual({ book: "high", version: 1, currency: "SAR" });
    expect(priceQuote("AE", now)).toEqual({ book: "high", version: 1, currency: "AED" });
    expect(priceQuote("KW", now).currency).toBe("AED");
  });

  it("quotes the Gulf currencies from 2026-10-18 (v2 numbers, confirmed in v3)", () => {
    const at = new Date("2026-10-18T00:00:00Z");
    for (const [country, currency] of [
      ["QA", "QAR"],
      ["KW", "KWD"],
      ["BH", "BHD"],
      ["OM", "OMR"],
    ] as const)
      expect(priceQuote(country, at)).toEqual({ book: "high", version: 3, currency });
    expect(PRICE_BOOK_VERSIONS.find((v) => v.version === 3)!.books.high).toEqual(
      PRICE_BOOK_VERSIONS.find((v) => v.version === 2)!.books.high,
    );
    // A year of BHD 25 a month: ten months over twelve, rounded down to a whole dinar.
    expect(
      quotedPeriodMinor({ book: "high", version: 2, currency: "BHD" }, "starter", "year"),
    ).toBe(20_000 * 12);
  });

  it("authors every plan in every currency of a version, Stripe-safe for 3-decimal currencies", () => {
    for (const v of PRICE_BOOK_VERSIONS)
      for (const [currency, list] of [
        ...Object.entries(v.books.high),
        ...Object.entries(v.books.low),
      ]) {
        expect(Object.keys(list).sort()).toEqual(["business", "enterprise", "pro", "starter"]);
        for (const amount of Object.values(list)) {
          expect(Number.isInteger(amount)).toBe(true);
          expect(currencyExponent(currency) === 3 ? amount % 10 : 0).toBe(0);
        }
      }
  });

  it("falls back to the default book while a market's book is unauthored", () => {
    expect(priceQuote("EG", now).book).toBe("high");
  });

  it("quotes the low book from version 3: EGP for Egypt, USD for the other low markets", () => {
    const at = new Date("2026-10-18T00:00:00Z");
    expect(priceQuote("EG", at)).toEqual({ book: "low", version: 3, currency: "EGP" });
    for (const country of ["MA", "TN", "DZ", "IQ", "PK"])
      expect(priceQuote(country, at)).toEqual({ book: "low", version: 3, currency: "USD" });
    expect(quotedPeriodMinor(priceQuote("EG", at), "starter", "month")).toBe(124_900);
    expect(quotedPeriodMinor(priceQuote("MA", at), "pro", "month")).toBe(4_500);
    // A year of EGP 1,249 a month: 1,040.83 a month rounded down to EGP 1,040.
    expect(quotedPeriodMinor(priceQuote("EG", at), "starter", "year")).toBe(104_000 * 12);
  });

  it("keeps a pinned (grandfathered) quote", () => {
    const pinned = { book: "high" as const, version: 1, currency: "SAR" };
    expect(priceQuote("AE", now, pinned)).toEqual(pinned);
    expect(priceQuote("AE", now, { ...pinned, version: 99 }).currency).toBe("AED");
  });

  it("picks the latest version in force", () => {
    expect(priceBookVersionAt(now).version).toBe(1);
    expect(priceBookVersionAt(new Date("2030-01-01")).version).toBe(
      PRICE_BOOK_VERSIONS.at(-1)!.version,
    );
    expect(priceBookVersionAt(new Date("2020-01-01")).version).toBe(1);
  });

  it("matches the AED list for AED quotes", () => {
    const q = priceQuote("AE", now);
    for (const interval of ["month", "year"] as const)
      expect(quotedPeriodMinor(q, "pro", interval)).toBe(
        academyPlanPeriodPriceMinor("pro", interval),
      );
  });
});

describe("charge book (a VPN gains nothing)", () => {
  it("charges the most expensive of the pinned book and the evidence", () => {
    expect(resolveChargeBook("low", evidenceBooks(["AE"]))).toBe("high"); // EG sign-up, AE card
    expect(resolveChargeBook("high", evidenceBooks(["AE", "AE"]))).toBe("high");
    expect(resolveChargeBook("high", evidenceBooks(["EG"]))).toBe("high"); // cheaper never applies
    expect(resolveChargeBook("low", evidenceBooks(["EG", null, "", undefined]))).toBe("low");
    expect(resolveChargeBook("low", [])).toBe("low");
    expect(resolveChargeBook("low", evidenceBooks(["EG", "EG", "SA"]))).toBe("high");
  });

  it("requotes on another book only where it has prices", () => {
    const from = { book: "high" as const, version: 1, currency: "SAR" };
    expect(quoteOnBook("high", from)).toEqual(from);
    expect(quoteOnBook("low", from)).toBeNull(); // low is unauthored in v1
    expect(quoteOnBook("high", { book: "low", version: 3, currency: "EGP" })).toEqual({
      book: "high",
      version: 3,
      currency: "AED",
    });
  });

  it("lists the low-book countries for the Radar value list", () => {
    expect(LOW_TIER_COUNTRIES).toEqual(["EG", "MA", "TN", "DZ", "IQ", "PK"]);
  });
});
