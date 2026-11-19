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

import { ANNUAL_MONTHS_CHARGED, type AcademyPlanId, type BillingInterval } from "./academy-plans";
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

/** What a billing country outside `MARKET_CURRENCY` is billed in, where its book authors it. */
export const FOREIGN_CURRENCY = "USD";

/** Monthly price per plan, in the currency's minor units. */
export type PlanPriceList = Readonly<Partial<Record<AcademyPlanId, number>>>;

export interface PriceBookVersion {
  version: number;
  /** ISO date (UTC) from which new subscriptions are quoted on this version. */
  effectiveFrom: string;
  /**
   * The exact instant it starts, for a version made from the stored catalogue (prices change at
   * midnight in Dubai, which is not a UTC day boundary). When set it wins over `effectiveFrom`.
   */
  effectiveAt?: string;
  /** book → currency → monthly prices. The first currency of a book is its fallback. */
  books: Readonly<Record<PriceBookId, Readonly<Record<string, PlanPriceList>>>>;
  /**
   * Per-month prices on yearly billing that the owner set by hand, where they differ from the
   * "ten months for twelve, rounded down" rule (book → currency → plan, minor units).
   */
  yearlyPerMonth?: Readonly<Partial<Record<PriceBookId, Readonly<Record<string, PlanPriceList>>>>>;
  /**
   * Currencies of this version that may not quote yet (prices derived, waiting for the owner):
   * those markets keep quoting the latest earlier version that has the currency.
   */
  unconfirmed?: Readonly<Partial<Record<PriceBookId, readonly string[]>>>;
}

/**
 * The owner has confirmed the version-4 QAR, KWD, BHD and OMR prices (derived by the version-2
 * rule, not priced by the D1–D29 pack): yes, 2026-11-14. Qatar, Kuwait, Bahrain and Oman quote
 * version 4 like the UAE and Saudi Arabia. While false, those markets kept quoting version 3.
 */
export const GULF_V4_CONFIRMED = true;

/**
 * The 2026-10-03 AED list (versions 1–3), written out so a later change to `ACADEMY_PLANS` can
 * never reprice a published version (grandfathering).
 */
const aedList: PlanPriceList = {
  starter: 24_900,
  pro: 44_900,
  business: 79_900,
  enterprise: 250_000,
};

/**
 * Every version, oldest first. Never edit a published version — add a new one with a later
 * `effectiveFrom` (existing subscriptions keep theirs). Version 1 is the 2026-10-03 list: AED,
 * SAR on the same numbers (as the pricing page already shows). Versions 1 and 2 leave the `low`
 * book unauthored (low markets bill on `high` there); version 3 authors it; version 4 is the
 * 2026-11-15 list (owner decisions D1, D2, D11, D12).
 */
const gulfV2: Readonly<Record<string, PlanPriceList>> = {
  AED: aedList,
  SAR: aedList,
  QAR: aedList,
  KWD: { starter: 21_000, pro: 38_000, business: 67_000, enterprise: 210_000 },
  BHD: { starter: 25_000, pro: 46_000, business: 82_000, enterprise: 260_000 },
  OMR: { starter: 26_000, pro: 47_000, business: 84_000, enterprise: 260_000 },
};

/** The low book as version 3 authored it (unchanged in version 4: D1–D29 do not price it). */
const lowV3: Readonly<Record<string, PlanPriceList>> = {
  USD: { starter: 2_500, pro: 4_500, business: 7_900, enterprise: 24_900 },
  EGP: { starter: 124_900, pro: 224_900, business: 399_900, enterprise: 1_249_900 },
};

/**
 * The 2026-11-15 AED list (D1 Business 1,099, D2 Enterprise from 3,299; Starter and Pro
 * unchanged). SAR and QAR use the same digits (D11; QAR kept on the AED digits as in version 2).
 */
const aedV4: PlanPriceList = {
  starter: 24_900,
  pro: 44_900,
  business: 109_900,
  enterprise: 329_900,
};

/**
 * The Gulf book of version 4. USD (D12, rule R10: AED ÷ 3.6725 × 1.0298, up to the dollar) is
 * listed last, so AED stays the book's fallback. KWD / BHD / OMR: Starter and Pro keep version
 * 2's points; Business and Enterprise are derived by version 2's own rule (AED → USD at the peg,
 * then KWD 0.307, BHD 0.376, OMR 0.3845, nearest whole unit; Enterprise to the nearest 10) —
 * the pack does not price these currencies; the owner confirmed them on 2026-11-14.
 */
const gulfV4: Readonly<Record<string, PlanPriceList>> = {
  AED: aedV4,
  SAR: aedV4,
  QAR: aedV4,
  KWD: { starter: 21_000, pro: 38_000, business: 92_000, enterprise: 280_000 },
  BHD: { starter: 25_000, pro: 46_000, business: 113_000, enterprise: 340_000 },
  OMR: { starter: 26_000, pro: 47_000, business: 115_000, enterprise: 350_000 },
  USD: { starter: 7_000, pro: 12_600, business: 30_900, enterprise: 92_600 },
};

/**
 * How long a subscription pinned to an older version keeps its price after version 4 raised it
 * (D1: current Business academies stay on AED 799 for 12 months). Moving them at the first
 * renewal after this date is an operator job (not built: the Stripe subscription keeps its price
 * until then, which is what the pin already does).
 */
export const GRANDFATHERED_UNTIL = "2027-11-15";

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
    books: { high: gulfV2, low: lowV3 },
  },
  {
    // Owner decisions D1–D29, accepted 2026-11-15 (pricing-final.md §2.5, §9).
    version: 4,
    effectiveFrom: "2026-11-15",
    books: { high: gulfV4, low: lowV3 },
    // The pack's table (§2.5): Starter yearly is USD 59 a month (the rule would give 58).
    yearlyPerMonth: { high: { USD: { starter: 5_900 } } },
    unconfirmed: { high: GULF_V4_CONFIRMED ? [] : ["QAR", "KWD", "BHD", "OMR"] },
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

/**
 * The version in force at `at`: the latest whose `effectiveFrom` has passed. `versions` is the
 * code's list unless the caller passes the billing catalogue's (`billing-catalogue.ts`).
 */
export function priceBookVersionAt(
  at: Date,
  versions: readonly PriceBookVersion[] = PRICE_BOOK_VERSIONS,
): PriceBookVersion {
  return [...versions].reverse().find((v) => versionStarted(v, at)) ?? versions[0]!;
}

/** Whether `v` has started at `at`: by its exact instant when it has one, else by its UTC day. */
function versionStarted(v: PriceBookVersion, at: Date): boolean {
  return v.effectiveAt
    ? new Date(v.effectiveAt).getTime() <= at.getTime()
    : v.effectiveFrom <= at.toISOString().slice(0, 10);
}

/** Book of a market country (unknown or missing → the default book). */
export function priceBookForCountry(country: string | null | undefined): PriceBookId {
  return PRICE_BOOK_MARKETS[(country ?? "").toUpperCase()] ?? DEFAULT_PRICE_BOOK;
}

/**
 * The quote for a billing country at `at`. `pinned` (the subscription's stored quote) wins while
 * its version still exists — that is grandfathering.
 */
/** Whether `version` may quote `currency` on `book` (authored and not waiting for the owner). */
function quotable(v: PriceBookVersion, book: PriceBookId, currency: string): boolean {
  return !!v.books[book]?.[currency] && !v.unconfirmed?.[book]?.includes(currency);
}

/**
 * The version a quote in `currency` on `book` uses at `at`: the latest version in force that may
 * quote it (an unconfirmed currency falls back to the version before). Null when none has it.
 */
export function quotableVersionAt(
  at: Date,
  book: PriceBookId,
  currency: string,
  versions: readonly PriceBookVersion[] = PRICE_BOOK_VERSIONS,
): PriceBookVersion | null {
  return (
    [...versions].reverse().find((v) => versionStarted(v, at) && quotable(v, book, currency)) ??
    null
  );
}

export function priceQuote(
  billingCountry: string | null | undefined,
  at: Date,
  pinned?: Partial<PriceQuote> | null,
  versions: readonly PriceBookVersion[] = PRICE_BOOK_VERSIONS,
): PriceQuote {
  if (pinned?.book && pinned.version && pinned.currency) {
    const v = versions.find((x) => x.version === pinned.version);
    if (v?.books[pinned.book]?.[pinned.currency])
      return { book: pinned.book, version: pinned.version, currency: pinned.currency };
  }
  const v = priceBookVersionAt(at, versions);
  const market = priceBookForCountry(billingCountry);
  const book = Object.keys(v.books[market]).length ? market : DEFAULT_PRICE_BOOK;
  // A country outside the listed markets is billed in USD where the book authors it (D12; the
  // pricing page already says "elsewhere in USD"), else the book's first currency. No country
  // at all stays on the book's first currency (AED), as before.
  const code = (billingCountry ?? "").trim().toUpperCase();
  const local = code ? (MARKET_CURRENCY[code] ?? FOREIGN_CURRENCY) : null;
  const currencies = Object.keys(v.books[book]);
  const currency = local && currencies.includes(local) ? local : currencies[0]!;
  // GULF_V4_CONFIRMED: an unconfirmed currency quotes the latest earlier version that has it.
  const version = quotableVersionAt(at, book, currency, versions)?.version ?? v.version;
  return { book, version, currency };
}

/** The monthly price of `plan` on a quote, in minor units; null when the book has none for it. */
export function quotedMonthlyMinor(
  q: PriceQuote,
  plan: AcademyPlanId,
  versions: readonly PriceBookVersion[] = PRICE_BOOK_VERSIONS,
): number | null {
  const v = versions.find((x) => x.version === q.version);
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
  versions: readonly PriceBookVersion[] = PRICE_BOOK_VERSIONS,
): number | null {
  const monthly = quotedMonthlyMinor(q, plan, versions);
  if (monthly === null || interval === "month") return monthly;
  const set = versions.find((x) => x.version === q.version)?.yearlyPerMonth?.[q.book]?.[
    q.currency
  ]?.[plan];
  if (set !== undefined) return set * 12;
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
export function quoteOnBook(
  book: PriceBookId,
  from: PriceQuote,
  versions: readonly PriceBookVersion[] = PRICE_BOOK_VERSIONS,
): PriceQuote | null {
  const currencies = Object.keys(
    versions.find((x) => x.version === from.version)?.books[book] ?? {},
  );
  const currency = currencies.includes(from.currency) ? from.currency : currencies[0];
  return currency ? { book, version: from.version, currency } : null;
}

/**
 * The quote a checkout or plan change for `target` is priced on (D1, R9). A live subscription
 * keeps its pinned version for the plan it is on (grandfathering: a Business academy subscribed
 * before version 4 keeps AED 799, also when it moves between monthly and yearly). Choosing any
 * other plan, or subscribing again with no live subscription (`currentPlan` null), is priced on
 * the version in force at `at`, in the pinned book and currency, so an old pin never buys a plan
 * at a price that no longer exists. Falls back to the pin when the new version lacks that price.
 */
export function quoteForPlanChange(
  pinned: PriceQuote,
  currentPlan: AcademyPlanId | null,
  target: AcademyPlanId,
  at: Date,
  versions: readonly PriceBookVersion[] = PRICE_BOOK_VERSIONS,
): PriceQuote {
  if (currentPlan === target) return pinned;
  const inForce = quotableVersionAt(at, pinned.book, pinned.currency, versions);
  if (!inForce || inForce.version <= pinned.version) return pinned;
  const next: PriceQuote = {
    book: pinned.book,
    version: inForce.version,
    currency: pinned.currency,
  };
  return quotedMonthlyMinor(next, target, versions) === null ? pinned : next;
}
