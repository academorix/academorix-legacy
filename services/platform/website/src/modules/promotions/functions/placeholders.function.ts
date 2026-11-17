// Academorix file contract:
// Purpose: Computes the live values for the placeholders in promotion words from the price book and the founding count.
// Boundary: what placeholders.function declares and nothing the rest of the promotions module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import {
  ACADEMY_PLANS,
  offerPriceFor,
  type CatalogueBook,
  type CatalogueCurrency,
} from "@academorix/domain";

import { formatFixed } from "../../../../catalogue-wire";
import type { Locale, PlaceholderValues } from "../../../../promotion-rule";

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
): PlaceholderValues {
  const offer = book.foundingOffers[offerKey];
  if (!offer) return {};
  const out: PlaceholderValues = {};
  const price = offerPriceFor(offer, { book: "high", currency });
  if (price) out.price = formatFixed(price.monthlyPriceMinor, currency, locale);
  const list = book.plans[offer.plan]?.monthly[currency];
  if (list !== undefined) out.list = formatFixed(list, currency, locale);
  out.months = new Intl.NumberFormat(locale).format(offer.lockMonths);
  out.plan = ACADEMY_PLANS[offer.plan].name;
  out.places = new Intl.NumberFormat(locale).format(offer.maxGrants);
  if (placesLeft !== null && placesLeft > 0)
    out.placesLeft = new Intl.NumberFormat(locale).format(placesLeft);
  return out;
}
