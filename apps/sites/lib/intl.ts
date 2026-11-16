import type { Money, SiteLocale } from "@academorix/domain";

/*
 * How a revamped academy site writes dates and money (lead decisions A1 and A2, 15 Nov 2026):
 *
 * - English dates follow the boards' British order ("Saturday 14 November"), so `en` formats as
 *   `en-GB`; Arabic and Russian keep their own locale.
 * - Money is written as the boards write it in every language: the currency's Latin code, then the
 *   amount with its own digits ("AED 450.00", in Arabic and Russian too). The amount comes from
 *   integer minor units; `formatMoney` stays the rest of the product's formatter.
 *
 * Type-only imports, so the tests load this file directly.
 */

/**
 * The Intl locale a site uses for dates, lists and numbers in the visited language. Digits are Latin
 * in every language (owner rule 6, 15 Nov): Arabic asks for them by name.
 */
export const intl = (locale: SiteLocale | string): string =>
  locale === "en" ? "en-GB" : locale === "ar" ? "ar-u-nu-latn" : locale;

/** Minor-unit exponent (as `currencyExponent` in @academorix/domain: BHD, KWD, OMR, JOD = 3). */
const exponent = (currency: string): number =>
  ["BHD", "KWD", "OMR", "JOD"].includes(currency) ? 3 : 2;

/** "AED 450.00" in every language (A1), from integer minor units. */
export function siteMoney(m: Money): string {
  const exp = exponent(m.currency);
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: m.currency,
    currencyDisplay: "code",
    minimumFractionDigits: exp,
    maximumFractionDigits: exp,
  }).format(m.amountMinor / 10 ** exp);
}
