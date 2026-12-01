import {
  CODE_CATALOGUE_BOOK,
  PRICE_BOOK_VERSIONS,
  billingCatalogueFrom,
  quotableVersionAt,
  quotedMonthlyMinor,
  type AcademyPlanId,
  type CatalogueCurrency,
  type PriceBookVersion,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  cloneBook,
  codeBookJson,
  setLeaf,
} from "../modules/catalogue/functions/catalogue-rule.function";
import { formatFixed } from "../modules/catalogue/functions/catalogue-wire.function";
import {
  PROMOTION_CURRENCIES,
  isPromotionCurrency,
  listMonthlyMinor,
  placeholderValues,
  promotionCurrencyOf,
  sentenceByCurrency,
  valuesMap,
  type PriceBooksAt,
  type PromotionCurrency,
} from "../modules/promotions/functions/placeholders.function";

/*
 * ACA-2488: a promotion's prices in every currency the landing shows. AED, SAR and USD come from the
 * catalogue in force (as before); QAR, KWD, BHD and OMR from the Gulf price book on the version a
 * checkout quotes that currency on, the rule the landing's pricing tables use. Money stays integer
 * minor units until `formatFixed` writes it (two decimals, three for the dinars and the rial).
 */

const NOW = new Date("2026-11-28T12:00:00Z");
const CODE: PriceBooksAt = { versions: PRICE_BOOK_VERSIONS, at: NOW };
const OFFER = "founding_2026";
const CATALOGUE: readonly CatalogueCurrency[] = ["AED", "SAR", "USD"];
const GULF: readonly PromotionCurrency[] = ["QAR", "KWD", "BHD", "OMR"];
const PLANS: readonly AcademyPlanId[] = ["starter", "pro", "business", "enterprise"];

/** The code book with the Pro AED list price moved (a stored catalogue version would do this). */
const proAedMovedTo = (minor: number) => {
  const book = cloneBook(codeBookJson());
  expect(setLeaf(book, "plans.pro.monthly.AED", minor)).toBeNull();
  return book;
};

/** What a checkout quotes for `plan` in `currency` at `at` on `versions`. */
const quoted = (
  currency: string,
  plan: AcademyPlanId,
  versions: readonly PriceBookVersion[] = PRICE_BOOK_VERSIONS,
  at: Date = NOW,
): number | null => {
  const v = quotableVersionAt(at, "high", currency, versions);
  return v
    ? quotedMonthlyMinor({ book: "high", version: v.version, currency }, plan, versions)
    : null;
};

describe("the promotion currencies", () => {
  it("are the seven the landing prices in, AED first", () => {
    expect(PROMOTION_CURRENCIES).toEqual(["AED", "SAR", "USD", "QAR", "KWD", "BHD", "OMR"]);
    for (const c of PROMOTION_CURRENCIES) expect(isPromotionCurrency(c)).toBe(true);
    for (const c of ["EUR", "EGP", "aed", "", null, 3]) expect(isPromotionCurrency(c)).toBe(false);
  });

  it("a query's currency is read in any case; anything else is AED, never an error", () => {
    expect(promotionCurrencyOf("kwd")).toBe("KWD");
    expect(promotionCurrencyOf(" Omr ")).toBe("OMR");
    expect(promotionCurrencyOf("QAR")).toBe("QAR");
    expect(promotionCurrencyOf("BHD")).toBe("BHD");
    expect(promotionCurrencyOf("USD")).toBe("USD");
    for (const v of [undefined, "", "EUR", "EGP", "AED;drop"])
      expect(promotionCurrencyOf(v)).toBe("AED");
  });
});

describe("the list price per currency", () => {
  it("AED, SAR and USD come from the catalogue book in force, unchanged", () => {
    const book = cloneBook(codeBookJson());
    for (const c of CATALOGUE)
      for (const plan of PLANS)
        expect(listMonthlyMinor(book, plan, c, CODE)).toBe(book.plans[plan].monthly[c]);
    // A record version that moved the AED price is what the placeholder reads.
    expect(listMonthlyMinor(proAedMovedTo(47_900), "pro", "AED", CODE)).toBe(47_900);
  });

  it("QAR, KWD, BHD and OMR come from the Gulf price book a checkout quotes today", () => {
    for (const c of GULF)
      for (const plan of PLANS) {
        const minor = listMonthlyMinor(CODE_CATALOGUE_BOOK, plan, c, CODE);
        expect(minor, `${plan} ${c}`).toBe(quoted(c, plan));
        expect(Number.isInteger(minor)).toBe(true);
      }
    // The owner-confirmed version-4 points (price-books.ts), in minor units.
    expect(listMonthlyMinor(CODE_CATALOGUE_BOOK, "pro", "KWD", CODE)).toBe(38_000);
    expect(listMonthlyMinor(CODE_CATALOGUE_BOOK, "pro", "BHD", CODE)).toBe(46_000);
    expect(listMonthlyMinor(CODE_CATALOGUE_BOOK, "pro", "OMR", CODE)).toBe(47_000);
    expect(listMonthlyMinor(CODE_CATALOGUE_BOOK, "business", "KWD", CODE)).toBe(92_000);
    expect(listMonthlyMinor(CODE_CATALOGUE_BOOK, "pro", "QAR", CODE)).toBe(44_900);
  });

  it("follows the price-book version in force at the instant asked (grandfathered versions stay put)", () => {
    // Before version 4 (2026-11-15) Business was KWD 67.000; from it, KWD 92.000.
    const before: PriceBooksAt = { versions: PRICE_BOOK_VERSIONS, at: new Date("2026-11-01") };
    expect(listMonthlyMinor(CODE_CATALOGUE_BOOK, "business", "KWD", before)).toBe(67_000);
    expect(listMonthlyMinor(CODE_CATALOGUE_BOOK, "business", "KWD", CODE)).toBe(92_000);
  });

  it("a stored catalogue version that moves the AED price moves QAR with it (QAR follows AED, D11)", () => {
    const book = proAedMovedTo(47_900);
    const billing = billingCatalogueFrom(
      [{ version: 2, effectiveAt: "2026-11-25T20:00:00.000Z", book }],
      NOW,
    );
    const record: PriceBooksAt = { versions: billing.versions, at: NOW };
    expect(listMonthlyMinor(book, "pro", "QAR", record)).toBe(47_900);
    expect(listMonthlyMinor(book, "pro", "QAR", record)).toBe(
      quoted("QAR", "pro", billing.versions),
    );
    // KWD, BHD and OMR are authored in the code and carried over unchanged.
    expect(listMonthlyMinor(book, "pro", "KWD", record)).toBe(38_000);
  });

  it("no authored price: null, so {list} is left out rather than invented", () => {
    const none: PriceBooksAt = { versions: [], at: NOW };
    for (const c of GULF) expect(listMonthlyMinor(CODE_CATALOGUE_BOOK, "pro", c, none)).toBeNull();
  });
});

describe("placeholders in every currency", () => {
  it("{list} is written with the currency's own decimals; {price} is the free offer in each", () => {
    for (const c of PROMOTION_CURRENCIES) {
      const v = placeholderValues(CODE_CATALOGUE_BOOK, OFFER, "en", c, 4, null, CODE);
      const minor = listMonthlyMinor(CODE_CATALOGUE_BOOK, "pro", c, CODE);
      expect(minor, c).not.toBeNull();
      expect(v.list).toBe(formatFixed(minor ?? 0, c, "en"));
      expect(v.price).toBe(formatFixed(0, c, "en"));
      expect(v.placesLeft).toBe("4");
    }
    const kwd = placeholderValues(CODE_CATALOGUE_BOOK, OFFER, "en", "KWD", null, null, CODE);
    expect(kwd.list).toMatch(/38\.000/);
    expect(kwd.price).toMatch(/0\.000/);
    expect(
      placeholderValues(CODE_CATALOGUE_BOOK, OFFER, "en", "QAR", null, null, CODE).list,
    ).toMatch(/449\.00/);
    expect(
      placeholderValues(CODE_CATALOGUE_BOOK, OFFER, "en", "OMR", null, null, CODE).list,
    ).toMatch(/47\.000/);
  });

  it("writes Arabic and Russian digits the way the rest of the price book does", () => {
    const ar = placeholderValues(CODE_CATALOGUE_BOOK, OFFER, "ar", "BHD", null, null, CODE);
    expect(ar.list).toBe(formatFixed(46_000, "BHD", "ar"));
    const ru = placeholderValues(CODE_CATALOGUE_BOOK, OFFER, "ru", "QAR", null, null, CODE);
    expect(ru.list).toBe(formatFixed(44_900, "QAR", "ru"));
  });

  it("without price books passed, the code's are read (the AED, SAR and USD values are unchanged)", () => {
    for (const c of CATALOGUE)
      expect(placeholderValues(CODE_CATALOGUE_BOOK, OFFER, "en", c, 2)).toEqual(
        placeholderValues(CODE_CATALOGUE_BOOK, OFFER, "en", c, 2, null, CODE),
      );
    expect(placeholderValues(CODE_CATALOGUE_BOOK, OFFER, "en", "KWD", 2).list).toMatch(/\.000/);
  });

  it("an unknown offer has no values in any currency", () => {
    for (const c of PROMOTION_CURRENCIES)
      expect(
        placeholderValues(CODE_CATALOGUE_BOOK, "unknown_offer", "en", c, 3, null, CODE),
      ).toEqual({});
  });

  it("with no authored price, {list} is absent and the rest stays", () => {
    const v = placeholderValues(CODE_CATALOGUE_BOOK, OFFER, "en", "KWD", 5, null, {
      versions: [],
      at: NOW,
    });
    expect(v).not.toHaveProperty("list");
    expect(v.placesLeft).toBe("5");
    expect(v.price).toMatch(/0\.000/);
  });
});

describe("the sentence per currency", () => {
  const valuesIn = (books: PriceBooksAt, left: number | null) => (c: PromotionCurrency) =>
    placeholderValues(CODE_CATALOGUE_BOOK, OFFER, "en", c, left, null, books);

  it("fills the sentence once per currency, each with its own price", () => {
    const out = sentenceByCurrency(
      "{plan} free for {months} months, then {list} a month.",
      valuesIn(CODE, null),
    );
    expect(Object.keys(out)).toEqual([...PROMOTION_CURRENCIES]);
    expect(out.KWD).toContain(formatFixed(38_000, "KWD", "en"));
    expect(out.BHD).toContain(formatFixed(46_000, "BHD", "en"));
    expect(out.OMR).toContain(formatFixed(47_000, "OMR", "en"));
    expect(out.QAR).toContain(formatFixed(44_900, "QAR", "en"));
    expect(out.AED).toContain(formatFixed(CODE_CATALOGUE_BOOK.plans.pro.monthly.AED, "AED", "en"));
    for (const t of Object.values(out)) expect(t).not.toContain("{");
  });

  it("leaves out a currency whose sentence cannot be written, keeping the others", () => {
    const out = sentenceByCurrency("Then {list} a month.", (c) =>
      placeholderValues(CODE_CATALOGUE_BOOK, OFFER, "en", c, null, null, {
        // no Gulf price books at all: only the catalogue's three can say {list}
        versions: [],
        at: NOW,
      }),
    );
    expect(Object.keys(out).sort()).toEqual(["AED", "SAR", "USD"]);
  });

  it("a sentence with no value anywhere is empty in every currency", () => {
    expect(sentenceByCurrency("{placesLeft} places left.", valuesIn(CODE, null))).toEqual({});
    expect(Object.keys(sentenceByCurrency("{placesLeft} places left.", valuesIn(CODE, 3)))).toEqual(
      [...PROMOTION_CURRENCIES],
    );
  });
});

describe("the preview's values map", () => {
  it("keeps only the placeholders that have a value", () => {
    expect(valuesMap({ price: "AED 0.00", list: undefined, months: "12" })).toEqual({
      price: "AED 0.00",
      months: "12",
    });
    expect(valuesMap({})).toEqual({});
  });
});
