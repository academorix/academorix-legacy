import { describe, expect, it } from "vitest";

import { academyPlanPeriodPriceMinor } from "./academy-plans";
import {
  PRICE_BOOK_VERSIONS,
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

  it("falls back to the default book while a market's book is unauthored", () => {
    expect(priceQuote("EG", now).book).toBe("high");
  });

  it("keeps a pinned (grandfathered) quote", () => {
    const pinned = { book: "high" as const, version: 1, currency: "SAR" };
    expect(priceQuote("AE", now, pinned)).toEqual(pinned);
    expect(priceQuote("AE", now, { ...pinned, version: 99 }).currency).toBe("AED");
  });

  it("picks the latest version in force", () => {
    expect(priceBookVersionAt(now).version).toBe(PRICE_BOOK_VERSIONS.at(-1)!.version);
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
