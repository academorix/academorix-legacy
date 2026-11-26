import type { AcademyPlanId, BillingInterval } from "./academy-plans";
import { money, type Money } from "./billing";
import type { PriceBookId } from "./price-books";

/*
 * Founding offers (backlog L13, owner decision 2026-11-11). An operator attaches an offer to an
 * academy invite; founding with that invite copies it onto the academy's plan record, and the
 * subscription checkout charges the offer's price instead of the price book's while the academy
 * subscribes to the offer's plan. The plan step shows it as one confirmation card. The offer is data
 * on the server, never a constant in a screen.
 *
 * Prices per market (owner decision 2026-11-11): an offer carries one monthly amount per price book
 * and currency, like the price books themselves. It applies only when the academy's quote (its book
 * and currency) matches a filled entry; any other academy is charged list price and the operator
 * sees "no founding price set for this currency yet". Every authored book has an entry (below).
 *
 * The lock (L13 review, finding 1): a checkout gets the offer only while the academy is inside
 * `lockMonths` from the day the offer was granted (`offerActive`). A subscription started inside the
 * lock keeps its Stripe price after it; nothing reprices it (moving it to list price is an owner
 * decision, not built). A re-subscribe or plan switch after the lock is list price.
 *
 * Granting (finding 2): at most `maxGrants` academies hold an offer (granted plus offer invites still
 * open), and no offer is granted after `grantableUntil`. Enforced when an operator issues an invite
 * or sets the offer on an academy, and again when an invite is redeemed.
 *
 * Yearly (owner decision 2026-11-11): the offer does not stack with "two months free"; a year on the
 * offer is 12 × its monthly price. After the lock the owner moves the academy to list price with
 * notice (not built).
 */

/** One market's founding price: the price book and currency it applies to, and its monthly amount. */
export interface FoundingOfferPrice {
  book: PriceBookId;
  /** ISO currency, upper case. */
  currency: string;
  /** Monthly price in minor units (integer). */
  monthlyPriceMinor: number;
}

export interface FoundingOffer {
  /** The plan the offer prices. Any other plan is charged from the price book. */
  plan: AcademyPlanId;
  /** The founding price per price book and currency; a market without an entry pays list price. */
  prices: readonly FoundingOfferPrice[];
  /** How long the price is promised, in months, from the day the offer is granted. */
  lockMonths: number;
  /** Most academies that may hold this offer (granted, plus open invites carrying it). */
  maxGrants: number;
  /** ISO instant after which the offer is no longer granted (invites, redemption, operator set). */
  grantableUntil: string;
}

export const FOUNDING_OFFERS = {
  /**
   * Founding academies, 2026: Pro at AED 249 a month (list AED 449), locked 12 months, the same
   * discount in every price book.
   */
  founding_2026: {
    plan: "pro",
    // Owner decision 2026-11-11: every book gets the UAE discount. Monthly = the book's Pro list
    // (price-book version 3) × 249 / 449, rounded half up to a whole major unit; books whose list
    // prices end in 9 (AED, SAR, QAR, EGP) then move up to the next whole amount ending in 9; books
    // listed in round whole units (KWD, BHD, OMR, USD) keep the whole unit (and the 3-decimal
    // currencies keep Stripe's trailing zero). Literal integers: no float maths at run time.
    prices: [
      { book: "high", currency: "AED", monthlyPriceMinor: 24_900 }, // list 449 → 249
      { book: "high", currency: "SAR", monthlyPriceMinor: 24_900 }, // list 449 → 249
      { book: "high", currency: "QAR", monthlyPriceMinor: 24_900 }, // list 449 → 249
      { book: "high", currency: "KWD", monthlyPriceMinor: 21_000 }, // list 38 → 21.073 → 21
      { book: "high", currency: "BHD", monthlyPriceMinor: 26_000 }, // list 46 → 25.51 → 26
      { book: "high", currency: "OMR", monthlyPriceMinor: 26_000 }, // list 47 → 26.065 → 26
      // Price-book version 4 adds USD to the Gulf book (D12): the same rule on its Pro list.
      { book: "high", currency: "USD", monthlyPriceMinor: 7_000 }, // list 126 → 69.87 → 70
      { book: "low", currency: "USD", monthlyPriceMinor: 2_500 }, // list 45 → 24.955 → 25
      { book: "low", currency: "EGP", monthlyPriceMinor: 124_900 }, // list 2,249 → 1,247.2 → 1,249
    ],
    lockMonths: 12,
    maxGrants: 10,
    // End of 31 December 2026 in the UAE (Gulf Standard Time, UTC+4).
    grantableUntil: "2026-12-31T23:59:59.999+04:00",
  },
} as const satisfies Record<string, FoundingOffer>;

export type FoundingOfferKey = keyof typeof FOUNDING_OFFERS;
export const FOUNDING_OFFER_KEYS = Object.keys(FOUNDING_OFFERS) as readonly FoundingOfferKey[];

export const isFoundingOfferKey = (v: unknown): v is FoundingOfferKey =>
  typeof v === "string" && Object.hasOwn(FOUNDING_OFFERS, v);

/**
 * The offer behind a stored key, or null for none / an unknown (retired) key. `offers` is the
 * code's list unless the caller passes the billing catalogue's (`billing-catalogue.ts`).
 */
export const foundingOffer = (
  key: string | null | undefined,
  offers: Readonly<Record<string, FoundingOffer>> = FOUNDING_OFFERS,
): FoundingOffer | null =>
  typeof key === "string" && Object.hasOwn(offers, key) ? offers[key]! : null;

/** The part of a price quote an offer is matched on. */
export interface OfferMarket {
  book: PriceBookId;
  currency: string;
}

/** The offer's price for the academy's market (book and currency both match), or null. */
export function offerPriceFor(
  offer: FoundingOffer | null,
  market: OfferMarket,
): FoundingOfferPrice | null {
  if (!offer) return null;
  const currency = market.currency.toUpperCase();
  return offer.prices.find((p) => p.book === market.book && p.currency === currency) ?? null;
}

/**
 * What one billing period costs under the offer, or null when it does not apply (another plan, or
 * no founding price for the academy's market). A year is 12 × the monthly offer: the offer does not
 * stack with the price books' "two months free".
 */
export function offeredPeriodMinor(
  offer: FoundingOffer | null,
  plan: AcademyPlanId,
  interval: BillingInterval,
  market: OfferMarket,
): number | null {
  if (!offer || offer.plan !== plan) return null;
  const price = offerPriceFor(offer, market);
  if (!price) return null;
  return interval === "month" ? price.monthlyPriceMinor : price.monthlyPriceMinor * 12;
}

/**
 * The end of the lock: `lockMonths` calendar months after the grant (same day and time, UTC).
 * Accepts the ISO text a raw SQL read hands back as well as a Date.
 */
export function offerLockedUntil(offer: FoundingOffer, grantedAt: Date | string): Date {
  const d = new Date(new Date(grantedAt).getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + offer.lockMonths);
  // A grant on the 31st ends on the last day of a shorter month, never spills into the next.
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

/** The offer prices a checkout now: granted (a grant time exists) and still inside the lock. */
export function offerActive(
  offer: FoundingOffer | null,
  grantedAt: Date | string | null | undefined,
  now: Date,
): boolean {
  return !!offer && !!grantedAt && now.getTime() < offerLockedUntil(offer, grantedAt).getTime();
}

export type OfferGrantRefusal = "unknown_offer" | "offer_closed" | "offer_full";

/**
 * Whether one more academy may receive the offer now. `held` counts academies that hold it plus
 * open invites carrying it (the caller's own pending grant excluded). Null when it may.
 */
export function offerGrantRefusal(
  key: string | null | undefined,
  held: number,
  now: Date,
  offers: Readonly<Record<string, FoundingOffer>> = FOUNDING_OFFERS,
): OfferGrantRefusal | null {
  const offer = foundingOffer(key, offers);
  if (!offer) return "unknown_offer";
  if (now.getTime() > new Date(offer.grantableUntil).getTime()) return "offer_closed";
  if (held >= offer.maxGrants) return "offer_full";
  return null;
}

/** A founding price's monthly amount as Money (for `formatMoney`). */
export const offerMonthlyPrice = (price: FoundingOfferPrice): Money =>
  money(price.monthlyPriceMinor, price.currency);
