import {
  ACADEMY_PLANS,
  CATALOGUE_CURRENCIES,
  FOUNDING_OFFER_DEFAULTS,
  PRICE_BOOK_VERSIONS,
  quotableVersionAt,
  quotedMonthlyMinor,
  type AcademyPlanId,
  type CatalogueBook,
  type CatalogueCurrency,
  type FoundingOffer,
  type PriceBookVersion,
} from "@academorix/domain";

import { formatFixed } from "../../catalogue/functions/catalogue-wire.function";
import { resolveText, type Locale, type PlaceholderValues } from "./promotion-rule.function";

/**
 * The currencies a promotion's prices are written in: the catalogue's own (AED, SAR, USD) and the
 * other Gulf currencies the landing prices in (QAR, KWD, BHD, OMR; ACA-2488). AED first: the
 * default, the words drawn before a visitor's currency is known.
 */
export type PromotionCurrency = "AED" | "SAR" | "USD" | "QAR" | "KWD" | "BHD" | "OMR";

export const PROMOTION_CURRENCIES: readonly PromotionCurrency[] = [
  "AED",
  "SAR",
  "USD",
  "QAR",
  "KWD",
  "BHD",
  "OMR",
];

export const isPromotionCurrency = (v: unknown): v is PromotionCurrency =>
  PROMOTION_CURRENCIES.some((c) => c === v);

const isCatalogueCurrency = (c: PromotionCurrency): c is CatalogueCurrency =>
  CATALOGUE_CURRENCIES.some((x) => x === c);

/** A currency asked for in a query (any case), else AED: an unknown one never fails. */
export const promotionCurrencyOf = (v: string | undefined): PromotionCurrency => {
  const c = (v ?? "AED").trim().toUpperCase();
  return isPromotionCurrency(c) ? c : "AED";
};

/**
 * The price books billing charges from, and the instant the prices are read at: where a currency
 * the catalogue does not hold (QAR, KWD, BHD, OMR) takes its list price. The caller passes
 * `billingCatalogueAt(now).versions` (the code's books with the approved catalogue versions laid
 * over them), so `{list}` in QAR is what a Qatari academy is quoted, never a conversion.
 */
export interface PriceBooksAt {
  versions: readonly PriceBookVersion[];
  at: Date;
}

/**
 * The plan's monthly list price in `currency`, integer minor units, or null when no price is
 * authored for it. AED, SAR and USD come from the catalogue in force (`book`), as before. QAR, KWD,
 * BHD and OMR come from the Gulf (`high`) price book, on the version a checkout quotes that
 * currency on at `at` (`quotableVersionAt`: an unconfirmed currency keeps its earlier version),
 * the same rule the landing's pricing page uses for its tables.
 */
export function listMonthlyMinor(
  book: CatalogueBook,
  plan: AcademyPlanId,
  currency: PromotionCurrency,
  books: PriceBooksAt,
): number | null {
  if (isCatalogueCurrency(currency)) return book.plans[plan]?.monthly[currency] ?? null;
  const v = quotableVersionAt(books.at, "high", currency, books.versions);
  return v
    ? quotedMonthlyMinor({ book: "high", version: v.version, currency }, plan, books.versions)
    : null;
}

/**
 * The values a promotion's placeholders resolve to, from the catalogue in force (`book`), the
 * price books (`books`, for the Gulf currencies the catalogue does not hold) and the live number.
 * A value that cannot be known is left OUT (the sentence holding it is dropped). `{placesLeft}` is
 * also left out at zero: the site never claims "0 places left".
 */
export function placeholderValues(
  book: CatalogueBook,
  offerKey: string,
  locale: Locale,
  currency: PromotionCurrency,
  placesLeft: number | null,
  liveTerms: FoundingOffer | null = null,
  books: PriceBooksAt = { versions: PRICE_BOOK_VERSIONS, at: new Date() },
): PlaceholderValues {
  const stored = book.foundingOffers[offerKey];
  if (!stored) return {};
  // ACA-2135: the terms in force (Ops-global settings) when known, else the book's (defaults).
  const offer: FoundingOffer = liveTerms ?? { ...FOUNDING_OFFER_DEFAULTS, ...stored };
  const out: PlaceholderValues = {};
  // The offer's price is one amount for every market (`offerPriceFor`), bounded to 0 (free).
  out.price = formatFixed(offer.monthlyPriceMinor, currency, locale);
  const list = listMonthlyMinor(book, offer.plan, currency, books);
  if (list !== null) out.list = formatFixed(list, currency, locale);
  out.months = new Intl.NumberFormat(locale).format(offer.lockMonths);
  out.plan = ACADEMY_PLANS[offer.plan].name;
  out.places = new Intl.NumberFormat(locale).format(offer.maxGrants);
  if (placesLeft !== null && placesLeft > 0)
    out.placesLeft = new Intl.NumberFormat(locale).format(placesLeft);
  return out;
}

/** The values as a plain map (the preview's wire): only the placeholders that have one. */
export function valuesMap(values: PlaceholderValues): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) if (v !== undefined) out[k] = v;
  return out;
}

/**
 * A promotion's sentence filled in every promotion currency (ACA-2488): the landing draws the
 * visitor's currency from one read. A currency the sentence cannot be written in (a placeholder it
 * holds has no value there) is left out, exactly as the asked currency's sentence is dropped.
 */
export function sentenceByCurrency(
  text: string,
  valuesIn: (currency: PromotionCurrency) => PlaceholderValues,
): Partial<Record<PromotionCurrency, string>> {
  const out: Partial<Record<PromotionCurrency, string>> = {};
  for (const currency of PROMOTION_CURRENCIES) {
    const filled = resolveText(text, valuesIn(currency));
    if (filled) out[currency] = filled;
  }
  return out;
}
