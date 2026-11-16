import type { Money, SiteLocale } from "@academorix/domain";

import { viewOf } from "./locales.ts";

/*
 * How a revamped academy site writes dates and money (lead decisions A1 and A2, 15 Nov 2026):
 *
 * - English dates follow the boards' British order ("Saturday 14 November"), so `en` formats as
 *   `en-GB`; every other language of the fifteen formats in its own locale (lib/locales.ts) with
 *   Latin digits and the Gregorian calendar.
 * - Money is written as the boards write it in every language: the currency's Latin code, then the
 *   amount with its own digits ("AED 450.00", in Arabic and Russian too). The amount comes from
 *   integer minor units; `formatMoney` stays the rest of the product's formatter.
 *
 * Type-only imports, so the tests load this file directly.
 */

/**
 * The Intl locale a site uses for dates, lists and numbers in the visited language. Digits are Latin
 * in every language (owner rule 6, 15 Nov): the languages whose own digits differ (Arabic, Urdu, Persian,
 * Hindi, Bengali, Malayalam) ask for them by name (`-u-nu-latn`), and Persian keeps the Gregorian calendar.
 * A tag no language of the fifteen owns is returned as given.
 */
export const intl = (locale: SiteLocale | string): string => {
  const v = viewOf(locale);
  return v === viewOf("en") && locale !== "en" ? locale : v.intl;
};

/** Minor-unit exponent (as `currencyExponent` in @academorix/domain: BHD, KWD, OMR, JOD = 3; a test pins the two tables equal). */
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

/**
 * The day a mark was last checked, "10 Nov 2026", from `YYYY-MM-DD` (the academy's own calendar day:
 * formatted as UTC so no zone moves it), in the visited language with Latin digits. An empty string
 * for anything that is not a day.
 */
export function markDay(day: string | null | undefined, locale: SiteLocale | string): string {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  const d = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(intl(locale), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);
}
