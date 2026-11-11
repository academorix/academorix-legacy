import { ANNUAL_MONTHS_CHARGED, type AcademyPlanId, type BillingInterval } from "./academy-plans";
import { currencyExponent, money, type Money } from "./billing";

/*
 * Founding offers (backlog L13, owner decision 2026-11-11). An operator attaches an offer to an
 * academy invite; founding with that invite copies it onto the academy's plan record, and the
 * subscription checkout charges the offer's price instead of the price book's while the academy
 * subscribes to the offer's plan in the offer's currency. The plan step shows it as one
 * confirmation card. The offer is data on the server, never a constant in a screen.
 *
 * "Locked for 12 months" is the promise shown: the price on the Stripe subscription is created
 * from this amount and is not repriced automatically afterwards (moving the academy to list price
 * after the lock is a deliberate operator action, not built).
 */

export interface FoundingOffer {
  /** The plan the offer prices. Any other plan is charged from the price book. */
  plan: AcademyPlanId;
  /** ISO currency the offer is written in; a quote in another currency gets list price. */
  currency: string;
  /** Monthly price in minor units (integer). */
  monthlyPriceMinor: number;
  /** How long the price is promised, in months. */
  lockMonths: number;
}

export const FOUNDING_OFFERS = {
  /** Founding academies, 2026: Pro at AED 249 a month (list AED 449), locked 12 months. */
  founding_2026: { plan: "pro", currency: "AED", monthlyPriceMinor: 24_900, lockMonths: 12 },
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
 * or a quote in another currency). A year is "ten months for twelve" with the per-month price
 * rounded down to a whole currency unit, the same rule as the price books.
 */
export function offeredPeriodMinor(
  offer: FoundingOffer | null,
  plan: AcademyPlanId,
  interval: BillingInterval,
  currency: string,
): number | null {
  if (!offer || offer.plan !== plan || offer.currency !== currency.toUpperCase()) return null;
  if (interval === "month") return offer.monthlyPriceMinor;
  const unit = 10 ** currencyExponent(offer.currency);
  const perMonth = Math.floor((offer.monthlyPriceMinor * ANNUAL_MONTHS_CHARGED) / 12);
  return Math.floor(perMonth / unit) * unit * 12;
}

/** The offer's monthly price as Money (for `formatMoney`). */
export const offerMonthlyPrice = (offer: FoundingOffer): Money =>
  money(offer.monthlyPriceMinor, offer.currency);
