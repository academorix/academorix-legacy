/*
 * Regional price books (row 20.17, owner asks 2026-10-17 §3) — what an ACADEMY pays Academorix in
 * its market. Countries map to a price book (`high` for the Gulf, `low` for e.g. Egypt); each book
 * carries prices AUTHORED per currency (never FX-derived), and the whole set is versioned with an
 * effective date. A subscription is pinned to the book / version / currency it was quoted on
 * (grandfathering): a later version only applies to new subscriptions.
 *
 * What an academy is charged follows its BILLING country (the country it signed up in), never the
 * visitor's IP; the landing's `CF-IPCountry` only picks what it displays.
 *
 * A book or currency with no authored prices yet falls back to the default book's first currency,
 * so an unauthored market is charged the current AED list rather than nothing.
 */

import {
  ACADEMY_PLANS,
  ACADEMY_PLAN_IDS,
  ANNUAL_MONTHS_CHARGED,
  type AcademyPlanId,
  type BillingInterval,
} from "./academy-plans";
import { currencyExponent } from "./billing";

export type PriceBookId = "high" | "low";

export const PRICE_BOOK_IDS: readonly PriceBookId[] = ["high", "low"];

export const DEFAULT_PRICE_BOOK: PriceBookId = "high";

/** Market → price book. A country not listed bills on the default book. */
export const PRICE_BOOK_MARKETS: Readonly<Record<string, PriceBookId>> = {
  AE: "high",
  SA: "high",
  QA: "high",
  KW: "high",
  BH: "high",
  OM: "high",
  EG: "low",
  // Owner decision 2026-10-18: the other low markets, billed in USD.
  MA: "low",
  TN: "low",
  DZ: "low",
  IQ: "low",
  PK: "low",
};

/** Countries on the `low` book — the Stripe Radar value list `low_tier_countries`. */
export const LOW_TIER_COUNTRIES: readonly string[] = Object.entries(PRICE_BOOK_MARKETS)
  .filter(([, book]) => book === "low")
  .map(([country]) => country);

/** The local billing currency of each market country. */
export const MARKET_CURRENCY: Readonly<Record<string, string>> = {
  AE: "AED",
  SA: "SAR",
  QA: "QAR",
  KW: "KWD",
  BH: "BHD",
  OM: "OMR",
  EG: "EGP",
  MA: "USD",
  TN: "USD",
  DZ: "USD",
  IQ: "USD",
  PK: "USD",
};

/** Monthly price per plan, in the currency's minor units. */
export type PlanPriceList = Readonly<Partial<Record<AcademyPlanId, number>>>;

export interface PriceBookVersion {
  version: number;
  /** ISO date (UTC) from which new subscriptions are quoted on this version. */
  effectiveFrom: string;
  /** book → currency → monthly prices. The first currency of a book is its fallback. */
  books: Readonly<Record<PriceBookId, Readonly<Record<string, PlanPriceList>>>>;
}

const aedList: PlanPriceList = Object.fromEntries(
  ACADEMY_PLAN_IDS.map((id) => [id, ACADEMY_PLANS[id].monthlyPriceMinor]),
);

/**
 * Every version, oldest first. Never edit a published version — add a new one with a later
 * `effectiveFrom` (existing subscriptions keep theirs). Version 1 is the 2026-10-03 list: AED from
 * `ACADEMY_PLANS`, SAR on the same numbers (as the pricing page already shows). Versions 1 and 2
 * leave the `low` book unauthored (low markets bill on `high` there); version 3 authors it.
 */
const gulfV2: Readonly<Record<string, PlanPriceList>> = {
  AED: aedList,
  SAR: aedList,
  QAR: aedList,
  KWD: { starter: 21_000, pro: 38_000, business: 67_000, enterprise: 210_000 },
  BHD: { starter: 25_000, pro: 46_000, business: 82_000, enterprise: 260_000 },
  OMR: { starter: 26_000, pro: 47_000, business: 84_000, enterprise: 260_000 },
};

export const PRICE_BOOK_VERSIONS: readonly PriceBookVersion[] = [
  {
    version: 1,
    effectiveFrom: "2026-10-03",
    books: { high: { AED: aedList, SAR: aedList }, low: {} },
  },
  {
    // Owner decision 2026-10-18 (rows 5.10 / 5.16): Gulf price points, authored from the AED list
    // at the 2026-10-18 rates (USD pegs QAR 3.64, BHD 0.376, OMR 0.3845; KWD 0.307) and rounded to
    // clean local points: QAR on the AED 9-ending numbers, the 3-decimal dinars / rial to whole
    // units (Stripe needs a trailing 0 there). The landing's pricing page reads these.
    version: 2,
    effectiveFrom: "2026-10-18",
    books: { high: gulfV2, low: {} },
  },
  {
    // Owner decision 2026-10-18 (questionnaire "EGP prices" / "Low book"): the `low` book. Gulf v2
    // numbers confirmed unchanged. USD is listed first, so it is the fallback for every low market
    // without its own currency (MA, TN, DZ, IQ, PK); Egypt bills in EGP. Enterprise is "from".
    version: 3,
    effectiveFrom: "2026-10-18",
    books: {
      high: gulfV2,
      low: {
        USD: { starter: 2_500, pro: 4_500, business: 7_900, enterprise: 24_900 },
        EGP: { starter: 124_900, pro: 224_900, business: 399_900, enterprise: 1_249_900 },
      },
    },
  },
];

/** What a subscription is quoted (and pinned) on. */
export interface PriceQuote {
  book: PriceBookId;
  version: number;
  currency: string;
}

export function isPriceBookId(v: unknown): v is PriceBookId {
  return v === "high" || v === "low";
}

/** The version in force at `at`: the latest whose `effectiveFrom` has passed. */
export function priceBookVersionAt(at: Date): PriceBookVersion {
  const day = at.toISOString().slice(0, 10);
  return (
    [...PRICE_BOOK_VERSIONS].reverse().find((v) => v.effectiveFrom <= day) ??
    PRICE_BOOK_VERSIONS[0]!
  );
}

/** Book of a market country (unknown or missing → the default book). */
export function priceBookForCountry(country: string | null | undefined): PriceBookId {
  return PRICE_BOOK_MARKETS[(country ?? "").toUpperCase()] ?? DEFAULT_PRICE_BOOK;
}

/**
 * The quote for a billing country at `at`. `pinned` (the subscription's stored quote) wins while
 * its version still exists — that is grandfathering.
 */
export function priceQuote(
  billingCountry: string | null | undefined,
  at: Date,
  pinned?: Partial<PriceQuote> | null,
): PriceQuote {
  if (pinned?.book && pinned.version && pinned.currency) {
    const v = PRICE_BOOK_VERSIONS.find((x) => x.version === pinned.version);
    if (v?.books[pinned.book]?.[pinned.currency])
      return { book: pinned.book, version: pinned.version, currency: pinned.currency };
  }
  const v = priceBookVersionAt(at);
  const market = priceBookForCountry(billingCountry);
  const book = Object.keys(v.books[market]).length ? market : DEFAULT_PRICE_BOOK;
  const local = MARKET_CURRENCY[(billingCountry ?? "").toUpperCase()];
  const currencies = Object.keys(v.books[book]);
  const currency = local && currencies.includes(local) ? local : currencies[0]!;
  return { book, version: v.version, currency };
}

/** The monthly price of `plan` on a quote, in minor units; null when the book has none for it. */
export function quotedMonthlyMinor(q: PriceQuote, plan: AcademyPlanId): number | null {
  const v = PRICE_BOOK_VERSIONS.find((x) => x.version === q.version);
  return v?.books[q.book]?.[q.currency]?.[plan] ?? null;
}

/**
 * What one billing period costs on a quote: a month, or a year of "ten months for twelve" with
 * the per-month price rounded down to a whole currency unit (the AED rule, per currency).
 */
export function quotedPeriodMinor(
  q: PriceQuote,
  plan: AcademyPlanId,
  interval: BillingInterval,
): number | null {
  const monthly = quotedMonthlyMinor(q, plan);
  if (monthly === null || interval === "month") return monthly;
  const unit = 10 ** currencyExponent(q.currency);
  const perMonth = Math.floor((monthly * ANNUAL_MONTHS_CHARGED) / 12);
  return Math.floor(perMonth / unit) * unit * 12;
}

const BOOK_RANK: Readonly<Record<PriceBookId, number>> = { low: 0, high: 1 };

/**
 * The book an academy is charged on (owner decision 2026-10-18, a VPN gains nothing): the most
 * expensive of its pinned book and the books its payment evidence points to. Evidence that
 * points to a cheaper book never lowers the charge.
 */
export function resolveChargeBook(
  pinned: PriceBookId,
  evidence: readonly PriceBookId[],
): PriceBookId {
  return evidence.reduce((top, b) => (BOOK_RANK[b] > BOOK_RANK[top] ? b : top), pinned);
}

/** Books of the evidence countries (card issuer, billing address, VAT); a missing country is no evidence. */
export function evidenceBooks(countries: readonly (string | null | undefined)[]): PriceBookId[] {
  return countries.filter((c): c is string => !!c?.trim()).map(priceBookForCountry);
}

/**
 * The same plan list on another book of the pinned version: the pinned currency where that book
 * has it authored, else its first currency. Null when the book has no prices (unauthored).
 */
export function quoteOnBook(book: PriceBookId, from: PriceQuote): PriceQuote | null {
  const currencies = Object.keys(
    PRICE_BOOK_VERSIONS.find((x) => x.version === from.version)?.books[book] ?? {},
  );
  const currency = currencies.includes(from.currency) ? from.currency : currencies[0];
  return currency ? { book, version: from.version, currency } : null;
}
