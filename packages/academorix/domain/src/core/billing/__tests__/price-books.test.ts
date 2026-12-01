import { describe, expect, it } from "vitest";

import { academyPlanPeriodPriceMinor } from "../academy-plans";
import { currencyExponent } from "../billing";
import {
  LOW_TIER_COUNTRIES,
  PRICE_BOOK_VERSIONS,
  evidenceBooks,
  quoteOnBook,
  resolveChargeBook,
  priceBookForCountry,
  priceBookVersionAt,
  GULF_V4_CONFIRMED,
  priceQuote,
  quotableVersionAt,
  quoteForPlanChange,
  quotedMonthlyMinor,
  quotedPeriodMinor,
} from "../price-books";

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

describe("version 4: the owner's D1–D29 list from 2026-11-15", () => {
  const at = new Date("2026-11-15T00:00:00Z");
  const v = (version: number, currency: string, book: "high" | "low" = "high") => ({
    book,
    version,
    currency,
  });

  it("raises Business to 1,099 and Enterprise to from 3,299; Starter and Pro unchanged", () => {
    expect(priceBookVersionAt(at).version).toBe(4);
    expect(priceBookVersionAt(new Date("2026-11-14T23:59:59Z")).version).toBe(3);
    const list = (q: ReturnType<typeof v>) =>
      (["starter", "pro", "business", "enterprise"] as const).map((p) => quotedMonthlyMinor(q, p));
    expect(list(v(4, "AED"))).toEqual([24_900, 44_900, 109_900, 329_900]);
    expect(list(v(4, "SAR"))).toEqual([24_900, 44_900, 109_900, 329_900]); // D11
    expect(list(v(4, "QAR"))).toEqual([24_900, 44_900, 109_900, 329_900]);
    expect(list(v(4, "USD"))).toEqual([7_000, 12_600, 30_900, 92_600]); // D12
    expect(list(v(4, "KWD"))).toEqual([21_000, 38_000, 92_000, 280_000]);
    expect(list(v(4, "BHD"))).toEqual([25_000, 46_000, 113_000, 340_000]);
    expect(list(v(4, "OMR"))).toEqual([26_000, 47_000, 115_000, 350_000]);
    // The low book is not priced by D1–D29: unchanged from version 3.
    expect(list(v(4, "USD", "low"))).toEqual(list(v(3, "USD", "low")));
    expect(list(v(4, "EGP", "low"))).toEqual(list(v(3, "EGP", "low")));
  });

  it("never reprices a published version (grandfathering): versions 1–3 keep Business at 799", () => {
    for (const version of [1, 2, 3])
      expect(quotedMonthlyMinor(v(version, "AED"), "business")).toBe(79_900);
    expect(quotedMonthlyMinor(v(3, "AED"), "enterprise")).toBe(250_000);
    expect(quotedPeriodMinor(v(4, "AED"), "business", "year")).toBe(91_500 * 12);
  });

  it("bills a country outside the listed markets in USD from version 4; no country stays AED", () => {
    expect(priceQuote("FR", at)).toEqual(v(4, "USD"));
    expect(priceQuote("GB", now)).toEqual(v(1, "AED")); // version 1 has no USD on the Gulf book
    expect(priceQuote(null, at)).toEqual(v(4, "AED"));
    expect(priceQuote("", at)).toEqual(v(4, "AED"));
    expect(priceQuote("AE", at)).toEqual(v(4, "AED"));
    expect(priceQuote("EG", at)).toEqual(v(4, "EGP", "low"));
  });

  it("keeps a live subscription's pinned price for its plan, prices any other plan on version 4", () => {
    const pin = v(3, "AED");
    // A Business academy subscribed before 2026-11-15 keeps AED 799 (also moving month ↔ year).
    expect(quoteForPlanChange(pin, "business", "business", at)).toEqual(pin);
    // A Pro academy moving up to Business pays the new Business price.
    const up = quoteForPlanChange(pin, "pro", "business", at);
    expect(up).toEqual(v(4, "AED"));
    expect(quotedMonthlyMinor(up, "business")).toBe(109_900);
    // No live subscription (a new or returning academy): the version in force.
    expect(quoteForPlanChange(pin, null, "business", at)).toEqual(v(4, "AED"));
    // Before version 4 is in force nothing moves.
    expect(quoteForPlanChange(pin, "pro", "business", now)).toEqual(pin);
    // A currency the new version lacks keeps the pin.
    expect(quoteForPlanChange(v(3, "XYZ"), "pro", "business", at)).toEqual(v(3, "XYZ"));
  });
});

describe("confirmed Gulf version-4 prices (owner, 2026-11-14) and the Starter USD year (L1)", () => {
  const at = new Date("2026-11-16T00:00:00Z");

  it("quotes Qatar, Kuwait, Bahrain and Oman on version 4: KWD 92 / BHD 113 / OMR 115 for Business", () => {
    expect(GULF_V4_CONFIRMED).toBe(true);
    for (const [country, currency] of [
      ["QA", "QAR"],
      ["KW", "KWD"],
      ["BH", "BHD"],
      ["OM", "OMR"],
    ] as const) {
      expect(priceQuote(country, at)).toEqual({ book: "high", version: 4, currency });
      expect(quotableVersionAt(at, "high", currency)?.version).toBe(4);
    }
    const list = (currency: string) =>
      (["business", "enterprise"] as const).map((p) =>
        quotedMonthlyMinor({ book: "high", version: 4, currency }, p),
      );
    expect(list("QAR")).toEqual([109_900, 329_900]);
    expect(list("KWD")).toEqual([92_000, 280_000]);
    expect(list("BHD")).toEqual([113_000, 340_000]);
    expect(list("OMR")).toEqual([115_000, 350_000]);
    // A plan change in those currencies is priced on version 4 too.
    const pin = { book: "high" as const, version: 3, currency: "KWD" };
    expect(quoteForPlanChange(pin, "pro", "business", at)).toEqual({ ...pin, version: 4 });
    // Before 2026-11-15 they still quote version 3.
    expect(priceQuote("KW", new Date("2026-11-14T12:00:00Z")).version).toBe(3);
  });

  it("charges Starter yearly in USD at 59 a month, as the pack's table says", () => {
    const q = { book: "high" as const, version: 4, currency: "USD" };
    expect(quotedPeriodMinor(q, "starter", "year")).toBe(5_900 * 12);
    expect(quotedPeriodMinor(q, "pro", "year")).toBe(10_500 * 12);
    expect(quotedPeriodMinor({ ...q, currency: "AED" }, "starter", "year")).toBe(20_700 * 12);
  });
});
