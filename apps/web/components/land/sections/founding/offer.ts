/**
 * The founding offer's facts, from code only: the offer (`FOUNDING_OFFERS.founding_2026` in
 * `@academorix/domain`: plan, monthly price per market, lock, cap, closing instant) and the price
 * book (the plan's list price, its limits and allowances). Every number the founding page, the home
 * bar and the pricing callout show is filled into the content's `{tokens}` from here, formatted
 * with the price formatter from integer minor units (every decimal, "AED 249.00").
 *
 * Places left are not known to the site: there is no public count yet, so `foundingPlacesLeft`
 * answers null and every "{left} places left" clause is left out (never guessed or counted down).
 */
import { money } from "@academorix/domain";
import {
  ACADEMY_PLANS,
  AI_TOKEN_CREDITS_PER_MONTH,
  ANNUAL_MONTHS_CHARGED,
  FOUNDING_OFFERS,
  TRIAL_DAYS,
  offerPriceFor,
  priceBookVersionAt,
  quotableVersionAt,
  quotedMonthlyMinor,
} from "@/lib/marketing/plan-facts";

import type { Locale } from "@/lib/i18n/locale";
import { fill } from "@/lib/marketing/copy";
import {
  foundingOfferOf,
  foundingPlacesLeftOf,
  getCatalogue,
  minorOf,
  type PublicCatalogue,
} from "@/lib/website/catalogue";

import { formatPrice } from "../pricing/format";

/** The offer this page sells. Its key is the founding marker on an application, too. */
export const OFFER_KEY = "founding_2026" as const;
export const OFFER = FOUNDING_OFFERS[OFFER_KEY];

/** The instant after which no invitation is sent or used (end of 31 December 2026, UAE time). */
export const CLOSES_AT = OFFER.grantableUntil;

/** Where the offer stands: open, every place held, or past the closing date. */
export type OfferState = "open" | "full" | "ended";

/**
 * Places left as the server counts them (granted offers plus open invitations, against the cap):
 * the website catalogue's `foundingOffers[].placesLeft`, a number only when the backend returned
 * one. Null (endpoint down, or no count) leaves every "{left} places left" clause out; the site
 * never guesses or counts down.
 */
export async function foundingPlacesLeft(): Promise<number | null> {
  return foundingPlacesLeftOf(OFFER_KEY);
}

/** The offer's state now: past the closing date, all places held (editor flag or a count of 0), or open. */
export function offerState(
  placesTaken: boolean | undefined,
  left: number | null,
  now: Date = new Date(),
): OfferState {
  if (now.getTime() > new Date(CLOSES_AT).getTime()) return "ended";
  if (placesTaken || left === 0) return "full";
  return "open";
}

/** A price from a currency's minor units with every decimal it is charged in, e.g. AED 249.00. */
const price = (minor: number, currency: string) => formatPrice(money(minor, currency));

/** The monthly founding price in a market (`high` book unless named), or null. */
function offerMinor(currency: string, book: "high" | "low" = "high"): number | null {
  return offerPriceFor(OFFER, { book, currency })?.monthlyPriceMinor ?? null;
}

/** The plan's monthly list price in AED from the price book version checkouts quote today. */
function listMinor(at: Date): number {
  const version = quotableVersionAt(at, "high", "AED")?.version ?? priceBookVersionAt(at).version;
  return (
    quotedMonthlyMinor({ book: "high", version, currency: "AED" }, OFFER.plan) ??
    ACADEMY_PLANS[OFFER.plan].monthlyPriceMinor
  );
}

/** Latin digits in every language, as the site's prices are. */
const numberLocale = (locale: Locale) => (locale === "en" ? "en-GB" : `${locale}-u-nu-latn`);

/** Every `{token}` the founding words may carry, formatted for `locale`. */
export function offerValues(locale: Locale, at: Date = new Date()): Record<string, string> {
  const plan = ACADEMY_PLANS[OFFER.plan];
  const n = (v: number) => new Intl.NumberFormat(numberLocale(locale)).format(v);
  const aed = offerMinor("AED") ?? 0;
  const list = listMinor(at);
  const sar = offerMinor("SAR");
  const usd = offerMinor("USD");
  const storage = plan.storageBytes === null ? null : plan.storageBytes / 1024 ** 3;
  const credits = AI_TOKEN_CREDITS_PER_MONTH[OFFER.plan];
  return {
    price: price(aed, "AED"),
    list: price(list, "AED"),
    saving: price(list - aed, "AED"),
    plan: plan.name,
    months: n(OFFER.lockMonths),
    places: n(OFFER.maxGrants),
    date: new Intl.DateTimeFormat(numberLocale(locale), {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "Asia/Dubai",
    }).format(new Date(CLOSES_AT)),
    trialDays: n(TRIAL_DAYS),
    freeMonths: n(12 - ANNUAL_MONTHS_CHARGED),
    athletes: plan.limits.athletes === null ? "" : n(plan.limits.athletes),
    branches: plan.limits.branches === null ? "" : n(plan.limits.branches),
    staff: plan.limits.staffLogins === null ? "" : n(plan.limits.staffLogins),
    credits: credits === null ? "" : n(credits),
    storage: storage === null ? "" : n(storage),
    sar: sar === null ? "" : price(sar, "SAR"),
    usd: usd === null ? "" : price(usd, "USD"),
  };
}

/** The offer's terms the catalogue owns, laid over the code's values (price, lock, cap, trial, free months). */
function catalogueValues(
  base: Record<string, string>,
  c: PublicCatalogue,
  locale: Locale,
): Record<string, string> {
  const offer = foundingOfferOf(c, OFFER_KEY);
  if (!offer) return base;
  const n = (v: number) => new Intl.NumberFormat(numberLocale(locale)).format(v);
  const out = { ...base };
  const aed = minorOf(offer.monthly, "AED");
  const list = minorOf(offer.list, "AED");
  if (aed !== null) out.price = price(aed, "AED");
  if (list !== null) out.list = price(list, "AED");
  if (aed !== null && list !== null) out.saving = price(list - aed, "AED");
  const sar = minorOf(offer.monthly, "SAR");
  const usd = minorOf(offer.monthly, "USD");
  if (sar !== null) out.sar = price(sar, "SAR");
  if (usd !== null) out.usd = price(usd, "USD");
  out.months = n(offer.lockMonths);
  out.places = n(offer.maxGrants);
  out.trialDays = n(c.trial.days);
  out.freeMonths = n(12 - (c.plans.find((p) => p.id === offer.plan)?.annualMonthsCharged ?? 12));
  return out;
}

/**
 * `offerValues` with the terms and prices the website catalogue serves (the ONE reader of the
 * price catalogue for the founding words). The endpoint down: exactly the code's values.
 */
export async function offerValuesNow(locale: Locale, at: Date = new Date()) {
  const base = offerValues(locale, at);
  const { catalogue } = await getCatalogue();
  return catalogue ? catalogueValues(base, catalogue, locale) : base;
}

/** Fills a founding string's tokens; `left` only when the server returned a number. */
export function offerText(
  template: string,
  values: Record<string, string>,
  left?: number | null,
): string {
  return fill(template, left == null ? values : { ...values, left: String(left) });
}

/**
 * The founding price split for the offer card's large figure: the currency code and the amount,
 * from the same two-decimal formatter (`formatPrice`) the price lists use.
 */
export function offerPriceParts(values?: Record<string, string>): {
  currency: string;
  amount: string;
} {
  const formatted = values?.price ?? price(offerMinor("AED") ?? 0, "AED");
  const m = /^([^\d\s]+)\s*([\d.,\s]+)$/.exec(formatted.trim());
  return m ? { currency: m[1]!, amount: m[2]!.trim() } : { currency: "", amount: formatted };
}
