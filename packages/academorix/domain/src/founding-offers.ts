import { ACADEMY_PLAN_IDS, type AcademyPlanId, type BillingInterval } from "./academy-plans";
import { money, type Money } from "./billing";
import type { PriceBookId } from "./price-books";

/*
 * Founding Academies (backlog L13; owner "founding yes", 23 Nov 2026, ACA-2135). Invite-only: an
 * operator attaches the offer to an academy invite (or sets it on an academy); founding with that
 * invite copies it onto the academy's plan record. Each founding academy gets the offer's free
 * months on the offer's plan from its start date (the grant), then moves to the plan's list price
 * with notice before the first charge. No charge is raised during the free months. Everyone else is
 * unchanged (paid plans after the standard trial).
 *
 * The terms are Ops-global settings (policy choices are settings, never constants), declared in
 * `services/platform/tenancy/settings.ts` under `FOUNDING_OFFER_SETTING_KEYS` and read by the server
 * through `foundingOfferFromSettings`. `FOUNDING_OFFER_DEFAULTS` are those settings' defaults, and
 * the only values a screen without a server answer may show:
 *
 *   foundingOffer.places             10   most academies holding the offer (granted + open invites)
 *   foundingOffer.freeMonths         12   months free from the start date
 *   foundingOffer.monthlyPriceMinor   0   the monthly price during the offer, integer minor units
 *                                         of the academy's billing currency (0 = free)
 *   foundingOffer.plan              pro   the plan the offer covers
 *   foundingOffer.noticeDays         30   days' notice before the first charge
 *
 * There is no closing date: Ops can grant while places remain.
 *
 * Free months: the subscription checkout charges the plan's list price with Stripe's trial running
 * to the first charge date (`offerFirstChargeAt`), so no invoice is paid inside the free window. A
 * paid price during the offer (`monthlyPriceMinor` > 0) is charged instead of list while the offer
 * is active; moving such a subscription to list afterwards is not built (the default is free).
 */

/** The one founding offer key. Stored on invites, plan records and grants since 2026-11-11. */
export const FOUNDING_OFFER_KEY = "founding_2026" as const;
export type FoundingOfferKey = typeof FOUNDING_OFFER_KEY;
export const FOUNDING_OFFER_KEYS: readonly FoundingOfferKey[] = [FOUNDING_OFFER_KEY];

/** The Ops-global setting keys that hold the offer's terms (tenancy's settings declare them). */
export const FOUNDING_OFFER_SETTING_KEYS = {
  places: "foundingOffer.places",
  freeMonths: "foundingOffer.freeMonths",
  monthlyPriceMinor: "foundingOffer.monthlyPriceMinor",
  plan: "foundingOffer.plan",
  noticeDays: "foundingOffer.noticeDays",
} as const;

/** Defaults and safe bounds of the numeric settings (one list for the declaration and the reader). */
export const FOUNDING_OFFER_BOUNDS = {
  places: { default: 10, min: 1, max: 100 },
  // Stripe keeps a trial at most 730 days: 24 months stays inside it.
  freeMonths: { default: 12, min: 1, max: 24 },
  monthlyPriceMinor: { default: 0, min: 0, max: 100_000_000 },
  noticeDays: { default: 30, min: 7, max: 90 },
} as const;

export const FOUNDING_OFFER_DEFAULT_PLAN: AcademyPlanId = "pro";

/** One market's price during the offer: the price book and currency, and its monthly amount. */
export interface FoundingOfferPrice {
  book: PriceBookId;
  /** ISO currency, upper case. */
  currency: string;
  /** Monthly price in minor units (integer); 0 while the offer is free. */
  monthlyPriceMinor: number;
}

/** The offer's terms, as the settings hold them. */
export interface FoundingOffer {
  /** The plan the offer covers. Any other plan is charged from the price book. */
  plan: AcademyPlanId;
  /** Monthly price during the offer, integer minor units of the academy's currency; 0 = free. */
  monthlyPriceMinor: number;
  /** Months free (or at the offer price) from the start date; the first list charge follows. */
  lockMonths: number;
  /** Places: most academies that may hold the offer (granted, plus open invites carrying it). */
  maxGrants: number;
  /** Days of notice before the first charge at list price. */
  noticeDays: number;
}

export const FOUNDING_OFFER_DEFAULTS: FoundingOffer = Object.freeze({
  plan: FOUNDING_OFFER_DEFAULT_PLAN,
  monthlyPriceMinor: FOUNDING_OFFER_BOUNDS.monthlyPriceMinor.default,
  lockMonths: FOUNDING_OFFER_BOUNDS.freeMonths.default,
  maxGrants: FOUNDING_OFFER_BOUNDS.places.default,
  noticeDays: FOUNDING_OFFER_BOUNDS.noticeDays.default,
});

const bounded = (v: unknown, b: { default: number; min: number; max: number }): number =>
  typeof v === "number" && Number.isInteger(v) && v >= b.min && v <= b.max ? v : b.default;

/**
 * The offer's terms from the settings' values (keyed by `FOUNDING_OFFER_SETTING_KEYS`). A missing or
 * out-of-range value falls back to its default, so a bad row can never switch the offer off or make
 * it unbounded.
 */
export function foundingOfferFromSettings(
  values: Readonly<Record<string, unknown>>,
): FoundingOffer {
  const k = FOUNDING_OFFER_SETTING_KEYS;
  const plan = values[k.plan];
  return {
    plan:
      typeof plan === "string" && (ACADEMY_PLAN_IDS as readonly string[]).includes(plan)
        ? (plan as AcademyPlanId)
        : FOUNDING_OFFER_DEFAULT_PLAN,
    monthlyPriceMinor: bounded(
      values[k.monthlyPriceMinor],
      FOUNDING_OFFER_BOUNDS.monthlyPriceMinor,
    ),
    lockMonths: bounded(values[k.freeMonths], FOUNDING_OFFER_BOUNDS.freeMonths),
    maxGrants: bounded(values[k.places], FOUNDING_OFFER_BOUNDS.places),
    noticeDays: bounded(values[k.noticeDays], FOUNDING_OFFER_BOUNDS.noticeDays),
  };
}

export const isFoundingOfferKey = (v: unknown): v is FoundingOfferKey => v === FOUNDING_OFFER_KEY;

/**
 * The offer behind a stored key, or null for none / an unknown (retired) key. `terms` are the
 * settings' current values (the server passes them); without them, the defaults.
 */
export const foundingOffer = (
  key: string | null | undefined,
  terms: FoundingOffer = FOUNDING_OFFER_DEFAULTS,
): FoundingOffer | null => (isFoundingOfferKey(key) ? terms : null);

/** Whether the offer charges nothing during its months (the default). */
export const offerIsFree = (offer: FoundingOffer | null): boolean =>
  !!offer && offer.monthlyPriceMinor === 0;

/** The part of a price quote an offer is matched on. */
export interface OfferMarket {
  book: PriceBookId;
  currency: string;
}

/** The offer's monthly price in the academy's market (one amount for every market), or null. */
export function offerPriceFor(
  offer: FoundingOffer | null,
  market: OfferMarket,
): FoundingOfferPrice | null {
  if (!offer) return null;
  return {
    book: market.book,
    currency: market.currency.toUpperCase(),
    monthlyPriceMinor: offer.monthlyPriceMinor,
  };
}

/**
 * What one billing period costs under a PAID offer, or null when the offer sets no paid price:
 * another plan, or a free offer (the period is then charged at list price, and the checkout's
 * trial covers the free months, `offerFirstChargeAt`). A year is 12 × the monthly offer.
 */
export function offeredPeriodMinor(
  offer: FoundingOffer | null,
  plan: AcademyPlanId,
  interval: BillingInterval,
  market: OfferMarket,
): number | null {
  if (!offer || offer.plan !== plan || offerIsFree(offer)) return null;
  const price = offerPriceFor(offer, market);
  if (!price) return null;
  return interval === "month" ? price.monthlyPriceMinor : price.monthlyPriceMinor * 12;
}

/**
 * The end of the offer's months: `lockMonths` calendar months after the grant (same day and time,
 * UTC). Accepts the ISO text a raw SQL read hands back as well as a Date.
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

const DAY_MS = 86_400_000;

/**
 * When the first charge at list price may fall: the end of the free months, but never sooner than
 * `noticeDays` after the notice went out (`noticeSentAt`), or, before it is sent, after `now`, the
 * earliest it could still go out. The checkout runs Stripe's trial to this instant.
 */
export function offerFirstChargeAt(
  offer: FoundingOffer,
  grantedAt: Date | string,
  opts: { noticeSentAt?: Date | string | null; now?: Date | null } = {},
): Date {
  const end = offerLockedUntil(offer, grantedAt).getTime();
  const from = opts.noticeSentAt ? new Date(opts.noticeSentAt) : (opts.now ?? null);
  if (!from) return new Date(end);
  return new Date(Math.max(end, from.getTime() + offer.noticeDays * DAY_MS));
}

/**
 * A day's margin on top of `noticeDays`: the hourly sweep sends the notice a day before the notice
 * period starts, so a missed run never leaves less than `noticeDays` between notice and charge.
 */
export const OFFER_NOTICE_MARGIN_DAYS = 1;

/**
 * Whether the first-charge notice is due now: not sent yet, and within `noticeDays` (plus the
 * margin) of the charge.
 */
export function offerNoticeDue(
  offer: FoundingOffer,
  firstChargeAt: Date | string,
  noticeSentAt: Date | string | null | undefined,
  now: Date,
): boolean {
  if (noticeSentAt) return false;
  const lead = (offer.noticeDays + OFFER_NOTICE_MARGIN_DAYS) * DAY_MS;
  return now.getTime() >= new Date(firstChargeAt).getTime() - lead;
}

/** The offer prices a checkout now: granted (a grant time exists) and still inside its months. */
export function offerActive(
  offer: FoundingOffer | null,
  grantedAt: Date | string | null | undefined,
  now: Date,
): boolean {
  return !!offer && !!grantedAt && now.getTime() < offerLockedUntil(offer, grantedAt).getTime();
}

export type OfferGrantRefusal = "unknown_offer" | "offer_full";

/**
 * Whether one more academy may receive the offer. `held` counts academies that hold it plus open
 * invites carrying it (the caller's own pending grant excluded); `offer` is the settings' terms.
 * Null when it may. There is no closing date: places are the only limit.
 */
export function offerGrantRefusal(
  key: string | null | undefined,
  held: number,
  terms: FoundingOffer = FOUNDING_OFFER_DEFAULTS,
): OfferGrantRefusal | null {
  const offer = foundingOffer(key, terms);
  if (!offer) return "unknown_offer";
  if (held >= offer.maxGrants) return "offer_full";
  return null;
}

/** Places used and in total, for an operator screen. */
export interface FoundingPlacesCount {
  used: number;
  total: number;
  full: boolean;
}

export const foundingPlacesCount = (held: number, offer: FoundingOffer): FoundingPlacesCount => ({
  used: held,
  total: offer.maxGrants,
  full: held >= offer.maxGrants,
});

/** An offer price's monthly amount as Money (for `formatMoney`). */
export const offerMonthlyPrice = (price: FoundingOfferPrice): Money =>
  money(price.monthlyPriceMinor, price.currency);
