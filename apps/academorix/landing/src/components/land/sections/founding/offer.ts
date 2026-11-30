/**
 * The founding offer's facts: the offer's terms (`FOUNDING_OFFER_DEFAULTS` in `@academorix/domain`:
 * plan, free months, places, notice days; Ops-global settings since ACA-2135, owner 23 Nov 2026)
 * and the price book (the plan's list price, its limits and allowances). Every number the founding
 * page, the home bar and the pricing callout show is filled into the content's `{tokens}` from
 * here: the code's defaults first, then the website catalogue's live values over them
 * (`offerValuesNow`). Prices are formatted with the price formatter from integer minor units
 * (every decimal, "AED 449.00").
 *
 * The offer is free: no charge during its months, then the plan's list price with notice before the
 * first charge. No founding price and no saving are shown anywhere, and there is no closing date
 * (Ops grants while places remain).
 *
 * Places left are only ever the server's count (`foundingPlacesLeft`); null leaves every
 * "{left} places left" clause out (never guessed or counted down).
 */
import { money } from "@academorix/domain";
import {
  ACADEMY_PLANS,
  AI_TOKEN_CREDITS_PER_MONTH,
  ANNUAL_MONTHS_CHARGED,
  FOUNDING_OFFER_DEFAULTS,
  FOUNDING_OFFER_KEY,
  TRIAL_DAYS,
  priceBookVersionAt,
  quotableVersionAt,
  quotedMonthlyMinor,
} from "@/src/functions/marketing/plan-facts.function";

import type { Locale } from "@/src/functions/i18n/locale.function";
import { fill } from "@/src/constants/marketing/copy.constant";
import {
  foundingOfferOf,
  foundingPlacesLeftOf,
  getCatalogue,
  minorOf,
  type PublicCatalogue,
} from "@/src/constants/website/catalogue.constant";

import { formatPrice } from "../pricing/format";

/** The offer this page sells. Its key is the founding marker on an application, too. */
export const OFFER_KEY = FOUNDING_OFFER_KEY;
/** The offer's terms as the code knows them (the settings' defaults). */
export const OFFER = FOUNDING_OFFER_DEFAULTS;

/** Where the offer stands: open, or every place held. There is no closing date. */
export type OfferState = "open" | "full";

/**
 * Places left as the server counts them (granted offers plus open invitations, against the
 * places): the website catalogue's `foundingOffers[].placesLeft`, a number only when the backend
 * returned one. Null (endpoint down, or no count) leaves every "{left} places left" clause out; the
 * site never guesses or counts down.
 */
export async function foundingPlacesLeft(): Promise<number | null> {
  return foundingPlacesLeftOf(OFFER_KEY);
}

/** The offer's state now: all places held (editor flag or a count of 0), or open. */
export function offerState(placesTaken: boolean | undefined, left: number | null): OfferState {
  return placesTaken || left === 0 ? "full" : "open";
}

/** A price from a currency's minor units with every decimal it is charged in, e.g. AED 449.00. */
const price = (minor: number, currency: string) => formatPrice(money(minor, currency));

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

/** Every `{token}` the founding words may carry, formatted for `locale` (the code's values). */
export function offerValues(locale: Locale, at: Date = new Date()): Record<string, string> {
  const plan = ACADEMY_PLANS[OFFER.plan];
  const n = (v: number) => new Intl.NumberFormat(numberLocale(locale)).format(v);
  const storage = plan.storageBytes === null ? null : plan.storageBytes / 1024 ** 3;
  const credits = AI_TOKEN_CREDITS_PER_MONTH[OFFER.plan];
  return {
    list: price(listMinor(at), "AED"),
    plan: plan.name,
    months: n(OFFER.lockMonths),
    places: n(OFFER.maxGrants),
    noticeDays: n(OFFER.noticeDays),
    trialDays: n(TRIAL_DAYS),
    freeMonths: n(12 - ANNUAL_MONTHS_CHARGED),
    athletes: plan.limits.athletes === null ? "" : n(plan.limits.athletes),
    branches: plan.limits.branches === null ? "" : n(plan.limits.branches),
    staff: plan.limits.staffLogins === null ? "" : n(plan.limits.staffLogins),
    credits: credits === null ? "" : n(credits),
    storage: storage === null ? "" : n(storage),
  };
}

/**
 * The offer's terms the catalogue owns (the live Ops settings and the price catalogue), laid over
 * the code's values: list price, free months, places, notice days, trial, yearly months free.
 */
function catalogueValues(
  base: Record<string, string>,
  c: PublicCatalogue,
  locale: Locale,
): Record<string, string> {
  const offer = foundingOfferOf(c, OFFER_KEY);
  if (!offer) return base;
  const n = (v: number) => new Intl.NumberFormat(numberLocale(locale)).format(v);
  const out = { ...base };
  const list = minorOf(offer.list, "AED");
  if (list !== null) out.list = price(list, "AED");
  out.months = n(offer.lockMonths);
  out.places = n(offer.maxGrants);
  out.noticeDays = n(offer.noticeDays);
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
