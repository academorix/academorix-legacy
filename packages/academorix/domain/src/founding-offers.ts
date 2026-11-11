import type { AcademyPlanId, BillingInterval } from "./academy-plans";
import { money, type Money } from "./billing";

/*
 * Founding offers (backlog L13, owner decision 2026-11-11). An operator attaches an offer to an
 * academy invite; founding with that invite copies it onto the academy's plan record, and the
 * subscription checkout charges the offer's price instead of the price book's while the academy
 * subscribes to the offer's plan in the offer's currency. The plan step shows it as one
 * confirmation card. The offer is data on the server, never a constant in a screen.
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
 * Yearly (owner decision assumed 2026-11-11, to confirm): the offer does not stack with "two months
 * free"; a year on the offer is 12 × its monthly price.
 */

export interface FoundingOffer {
  /** The plan the offer prices. Any other plan is charged from the price book. */
  plan: AcademyPlanId;
  /** ISO currency the offer is written in; a quote in another currency gets list price. */
  currency: string;
  /** Monthly price in minor units (integer). */
  monthlyPriceMinor: number;
  /** How long the price is promised, in months, from the day the offer is granted. */
  lockMonths: number;
  /** Most academies that may hold this offer (granted, plus open invites carrying it). */
  maxGrants: number;
  /** ISO instant after which the offer is no longer granted (invites, redemption, operator set). */
  grantableUntil: string;
}

export const FOUNDING_OFFERS = {
  /** Founding academies, 2026: Pro at AED 249 a month (list AED 449), locked 12 months. */
  founding_2026: {
    plan: "pro",
    currency: "AED",
    monthlyPriceMinor: 24_900,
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

/** The offer behind a stored key, or null for none / an unknown (retired) key. */
export const foundingOffer = (key: string | null | undefined): FoundingOffer | null =>
  isFoundingOfferKey(key) ? FOUNDING_OFFERS[key] : null;

/**
 * What one billing period costs under the offer, or null when it does not apply (another plan,
 * or a quote in another currency). A year is 12 × the monthly offer: the offer does not stack
 * with the price books' "two months free" (owner decision assumed, see above).
 */
export function offeredPeriodMinor(
  offer: FoundingOffer | null,
  plan: AcademyPlanId,
  interval: BillingInterval,
  currency: string,
): number | null {
  if (!offer || offer.plan !== plan || offer.currency !== currency.toUpperCase()) return null;
  return interval === "month" ? offer.monthlyPriceMinor : offer.monthlyPriceMinor * 12;
}

/** The end of the lock: `lockMonths` calendar months after the grant (same day and time, UTC). */
export function offerLockedUntil(offer: FoundingOffer, grantedAt: Date): Date {
  const d = new Date(grantedAt.getTime());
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
  grantedAt: Date | null | undefined,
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
): OfferGrantRefusal | null {
  const offer = foundingOffer(key);
  if (!offer) return "unknown_offer";
  if (now.getTime() > new Date(offer.grantableUntil).getTime()) return "offer_closed";
  if (held >= offer.maxGrants) return "offer_full";
  return null;
}

/** The offer's monthly price as Money (for `formatMoney`). */
export const offerMonthlyPrice = (offer: FoundingOffer): Money =>
  money(offer.monthlyPriceMinor, offer.currency);
