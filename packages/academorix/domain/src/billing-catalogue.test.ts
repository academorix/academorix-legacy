import { describe, expect, it } from "vitest";

import { ACADEMY_PLAN_IDS, BILLING_INTERVALS, TRIAL_DAYS } from "./academy-plans";
import {
  billingCatalogueFrom,
  CATALOGUE_PRICE_BOOK_BASE,
  CODE_BILLING_CATALOGUE,
  type StoredCatalogueVersion,
} from "./billing-catalogue";
import { FOUNDING_OFFERS, foundingOffer, offerGrantRefusal } from "./founding-offers";
import {
  PRICE_BOOK_VERSIONS,
  priceQuote,
  quotedMonthlyMinor,
  quotedPeriodMinor,
  priceBookVersionAt,
  quoteForPlanChange,
} from "./price-books";
import {
  ADD_ON_IDS,
  CODE_CATALOGUE_BOOK,
  type CatalogueBook,
  CATALOGUE_CURRENCIES,
  catalogueProblems,
} from "./pricing-catalogue";

const NOW = new Date("2026-12-01T10:00:00Z");

/** What the website service stores: the code book as jsonb (a JSON round trip, keys in any order). */
const stored = (version: number, effectiveAt: string, book: unknown): StoredCatalogueVersion => ({
  version,
  effectiveAt,
  book: JSON.parse(JSON.stringify(book)) as CatalogueBook,
});

const IMPORT = stored(1, "2026-11-15T00:00:00.000Z", CODE_CATALOGUE_BOOK);

const edited = (mutate: (b: CatalogueBook) => void): CatalogueBook => {
  const b = JSON.parse(JSON.stringify(CODE_CATALOGUE_BOOK)) as CatalogueBook;
  mutate(b);
  return b;
};

describe("parity: the stored catalogue equals the code catalogue", () => {
  const record = IMPORT.book;

  it("holds every plan, add-on, pack and meter of the code, value for value", () => {
    expect(record.plans).toEqual(CODE_CATALOGUE_BOOK.plans);
    expect(record.addOns).toEqual(CODE_CATALOGUE_BOOK.addOns);
    expect(record.packs).toEqual(CODE_CATALOGUE_BOOK.packs);
    expect(record.meters).toEqual(CODE_CATALOGUE_BOOK.meters);
    expect(record.trial).toEqual(CODE_CATALOGUE_BOOK.trial);
    expect(record.foundingOffers).toEqual(CODE_CATALOGUE_BOOK.foundingOffers);
    expect(Object.keys(record.addOns)).toEqual([...ADD_ON_IDS]);
    expect(catalogueProblems(record)).toEqual([]);
  });

  it("charges what the code charges: every plan, currency, interval and market", () => {
    const from = billingCatalogueFrom([IMPORT], NOW);
    expect(from.skipped).toEqual([]);
    expect(from.versions).toEqual(PRICE_BOOK_VERSIONS);
    for (const v of PRICE_BOOK_VERSIONS)
      for (const book of ["high", "low"] as const)
        for (const currency of Object.keys(v.books[book]))
          for (const plan of ACADEMY_PLAN_IDS) {
            const q = { book, version: v.version, currency };
            expect(quotedMonthlyMinor(q, plan, from.versions)).toBe(quotedMonthlyMinor(q, plan));
            for (const interval of BILLING_INTERVALS)
              expect(quotedPeriodMinor(q, plan, interval, from.versions)).toBe(
                quotedPeriodMinor(q, plan, interval),
              );
          }
    for (const c of ["AE", "SA", "QA", "KW", "BH", "OM", "EG", "MA", "PK", "GB", null])
      expect(priceQuote(c, NOW, null, from.versions)).toEqual(priceQuote(c, NOW, null));
  });

  it("the catalogue's own plan prices are the version-4 Gulf prices (AED, SAR, USD)", () => {
    const v = priceBookVersionAt(NOW);
    for (const plan of ACADEMY_PLAN_IDS)
      for (const currency of CATALOGUE_CURRENCIES)
        expect(record.plans[plan].monthly[currency]).toBe(v.books.high[currency]![plan]);
  });

  it("offers and trial equal the code's", () => {
    const from = billingCatalogueFrom([IMPORT], NOW);
    expect(from.source).toBe("record");
    expect(from.foundingOffers).toEqual(FOUNDING_OFFERS);
    expect(from.trial).toEqual({ days: TRIAL_DAYS, plan: CODE_CATALOGUE_BOOK.trial.plan });
  });

  it("with nothing stored, or nothing in force yet, it is the code", () => {
    expect(billingCatalogueFrom([], NOW)).toEqual(CODE_BILLING_CATALOGUE);
    const later = stored(1, "2027-01-01T00:00:00.000Z", CODE_CATALOGUE_BOOK);
    expect(billingCatalogueFrom([later], NOW).source).toBe("code");
  });
});

describe("a stored version that changes a plan price", () => {
  const proUp = edited((b) => {
    (b.plans.pro.monthly as { AED: number }).AED = 49_900;
    (b.plans.pro.monthly as { SAR: number }).SAR = 49_900;
  });
  const v2 = stored(2, "2027-01-01T00:00:00.000Z", proUp);

  it("adds a new price-book version and leaves the code's versions alone", () => {
    const c = billingCatalogueFrom([IMPORT, v2], new Date("2027-02-01T00:00:00Z"));
    expect(c.versions.slice(0, PRICE_BOOK_VERSIONS.length)).toEqual(PRICE_BOOK_VERSIONS);
    const added = c.versions.at(-1)!;
    expect(added.version).toBe(CATALOGUE_PRICE_BOOK_BASE + 2);
    expect(added.effectiveFrom).toBe("2027-01-01");
    expect(added.books.high.AED!.pro).toBe(49_900);
    expect(added.books.high.QAR!.pro).toBe(49_900); // QAR follows AED (same digits in version 4)
    expect(added.books.high.KWD).toEqual(PRICE_BOOK_VERSIONS.at(-1)!.books.high.KWD);
    expect(added.books.low).toEqual(PRICE_BOOK_VERSIONS.at(-1)!.books.low);
  });

  it("new quotes use it from its date; a pin on version 4 keeps its price", () => {
    const c = billingCatalogueFrom([IMPORT, v2], new Date("2027-02-01T00:00:00Z"));
    const before = priceQuote("AE", new Date("2026-12-15T00:00:00Z"), null, c.versions);
    expect(before.version).toBe(4);
    const after = priceQuote("AE", new Date("2027-02-01T00:00:00Z"), null, c.versions);
    expect(after.version).toBe(102);
    expect(quotedMonthlyMinor(after, "pro", c.versions)).toBe(49_900);
    const pinned = { book: "high" as const, version: 4, currency: "AED" };
    expect(priceQuote("AE", new Date("2027-02-01T00:00:00Z"), pinned, c.versions)).toEqual(pinned);
    expect(quotedMonthlyMinor(pinned, "pro", c.versions)).toBe(44_900);
    // a running Pro subscription keeps its pinned price; a switch to Starter is quoted on the new version
    const atNew = new Date("2027-02-01T00:00:00Z");
    expect(quoteForPlanChange(pinned, "pro", "pro", atNew, c.versions)).toEqual(pinned);
    expect(quoteForPlanChange(pinned, "pro", "business", atNew, c.versions).version).toBe(102);
  });

  it("starts at midnight in Dubai, the same instant the site switches", () => {
    const dubai = stored(2, "2026-12-31T20:00:00.000Z", proUp); // 1 Jan 2027, 00:00 in Dubai
    const c = billingCatalogueFrom([IMPORT, dubai], new Date("2027-02-01T00:00:00Z"));
    expect(c.versions.at(-1)!.effectiveFrom).toBe("2027-01-01");
    const q = (iso: string) => priceQuote("AE", new Date(iso), null, c.versions).version;
    expect(q("2026-12-31T19:59:59.999Z")).toBe(4);
    expect(q("2026-12-31T20:00:00.000Z")).toBe(102);
  });

  it("drops an owner-set yearly price for the plan whose monthly price moved, and keeps the rest", () => {
    const usd = edited((b) => {
      (b.plans.starter.monthly as { USD: number }).USD = 7_500;
    });
    const c = billingCatalogueFrom(
      [IMPORT, stored(2, "2027-01-01T00:00:00.000Z", usd)],
      new Date("2027-02-01T00:00:00Z"),
    );
    const added = c.versions.at(-1)!;
    expect(added.yearlyPerMonth?.high?.USD?.starter).toBeUndefined();
    const q = { book: "high" as const, version: added.version, currency: "USD" };
    // the rule now: ten months for twelve, rounded down to a whole dollar
    expect(quotedPeriodMinor(q, "starter", "year", c.versions)).toBe(
      Math.floor(Math.floor((7_500 * 10) / 12) / 100) * 100 * 12,
    );
  });

  it("a version that changes only words, allowances or add-ons adds no price-book version", () => {
    const words = edited((b) => {
      (b.plans.pro.capacity as { athletes: number }).athletes += 10;
    });
    const c = billingCatalogueFrom([IMPORT, stored(2, "2027-01-01T00:00:00.000Z", words)], NOW);
    expect(c.versions).toEqual(PRICE_BOOK_VERSIONS);
  });

  it("refuses to lay a changed price before the version it follows, and says so", () => {
    const early = stored(2, "2026-11-01T00:00:00.000Z", proUp);
    const c = billingCatalogueFrom([early], NOW);
    expect(c.versions).toEqual(PRICE_BOOK_VERSIONS);
    expect(c.skipped).toHaveLength(1);
    expect(c.skipped[0]!.version).toBe(2);
  });
});

describe("founding offers and the trial from the stored version", () => {
  it("a stored offer replaces the code's of the same key; a key it lacks stays", () => {
    const longer = edited((b) => {
      (b.foundingOffers as Record<string, { lockMonths: number }>).founding_2026!.lockMonths = 18;
    });
    const c = billingCatalogueFrom([stored(2, "2026-11-20T00:00:00.000Z", longer)], NOW);
    expect(foundingOffer("founding_2026", c.foundingOffers)?.lockMonths).toBe(18);
    const none = edited((b) => {
      (b as { foundingOffers: object }).foundingOffers = {};
    });
    const d = billingCatalogueFrom([stored(2, "2026-11-20T00:00:00.000Z", none)], NOW);
    expect(foundingOffer("founding_2026", d.foundingOffers)).toEqual(FOUNDING_OFFERS.founding_2026);
  });

  it("the grant rules read the offers they are given", () => {
    const closed = { founding_2026: { ...FOUNDING_OFFERS.founding_2026, maxGrants: 1 } };
    expect(offerGrantRefusal("founding_2026", 1, new Date("2026-11-20"), closed)).toBe(
      "offer_full",
    );
    expect(offerGrantRefusal("founding_2026", 1, new Date("2026-11-20"))).toBeNull();
    expect(offerGrantRefusal("__proto__", 0, NOW, closed)).toBe("unknown_offer");
  });

  it("the trial length comes from the version in force", () => {
    const longer = edited((b) => {
      (b.trial as { days: number }).days = 30;
    });
    const c = billingCatalogueFrom([stored(2, "2026-11-20T00:00:00.000Z", longer)], NOW);
    expect(c.trial.days).toBe(30);
  });
});
