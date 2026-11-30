import {
  ACADEMY_PLANS,
  FOUNDING_OFFER_DEFAULTS,
  type CatalogueBook,
  type CatalogueCurrency,
  type FoundingOffer,
} from "@academorix/domain";

import { formatFixed } from "../../catalogue/functions/catalogue-wire.function";
import type { Locale, PlaceholderValues } from "./promotion-rule.function";

/**
 * The values a promotion's placeholders resolve to, from the catalogue in force (`book`) and the
 * live number. A value that cannot be known is left OUT (the sentence holding it is dropped).
 * `{placesLeft}` is also left out at zero: the site never claims "0 places left".
 */
export function placeholderValues(
  book: CatalogueBook,
  offerKey: string,
  locale: Locale,
  currency: CatalogueCurrency,
  placesLeft: number | null,
  liveTerms: FoundingOffer | null = null,
): PlaceholderValues {
  const stored = book.foundingOffers[offerKey];
  if (!stored) return {};
  // ACA-2135: the terms in force (Ops-global settings) when known, else the book's (defaults).
  const offer: FoundingOffer = liveTerms ?? { ...FOUNDING_OFFER_DEFAULTS, ...stored };
  const out: PlaceholderValues = {};
  out.price = formatFixed(offer.monthlyPriceMinor, currency, locale);
  const list = book.plans[offer.plan]?.monthly[currency];
  if (list !== undefined) out.list = formatFixed(list, currency, locale);
  out.months = new Intl.NumberFormat(locale).format(offer.lockMonths);
  out.plan = ACADEMY_PLANS[offer.plan].name;
  out.places = new Intl.NumberFormat(locale).format(offer.maxGrants);
  if (placesLeft !== null && placesLeft > 0)
    out.placesLeft = new Intl.NumberFormat(locale).format(placesLeft);
  return out;
}
