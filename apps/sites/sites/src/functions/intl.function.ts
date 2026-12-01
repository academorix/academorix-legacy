import type { Money, SiteLocale } from "@academorix/domain";

import { viewOf } from "./locales.function.ts";

/*
 * How a revamped academy site writes dates and money (lead decisions A1 and A2, 15 Nov 2026):
 *
 * - English dates follow the boards' British order ("Saturday 14 November"), so `en` formats as
 *   `en-GB`; every other language of the fifteen formats in its own locale (src/functions/locales.function.ts) with
 *   Latin digits and the Gregorian calendar.
 * - Money is written as the boards write it in every language: the currency's Latin code, then the
 *   amount with its own digits ("AED 450.00", in Arabic and Russian too). The amount comes from
 *   integer minor units; `formatMoney` stays the rest of the product's formatter.
 *
 * This file is the sites' one shared formatter (ui.md "Public academy sites: library-free"; CTO 27 Nov
 * 2026): `packages/academorix/cli/src/core/scripts/check/check-shared-logic.script.mjs` allows a direct `Intl.*` here and nowhere else in the
 * sites, so every date, list, number and plural of a site page goes through the helpers below, with
 * the language decided once by `intl`.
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

type When = Date | number;

/** A date or a time in the visited language (`intl`: Latin digits, en-GB for English), the caller's fields and zone. */
export function siteDate(
  locale: SiteLocale | string,
  value: When,
  options: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat(intl(locale), options).format(value);
}

/** The same date as its parts, for a caller that lays the pieces out itself. */
export function siteDateParts(
  locale: SiteLocale | string,
  value: When,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormatPart[] {
  return new Intl.DateTimeFormat(intl(locale), options).formatToParts(value);
}

/** A span of dates as the visited language writes it ("14 to 20 November"). */
export function siteDateRange(
  locale: SiteLocale | string,
  from: When,
  to: When,
  options: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat(intl(locale), options).formatRange(from, to);
}

/** "A, B and C" in the visited language (British English: no comma before "and"). */
export function siteList(
  locale: SiteLocale | string,
  items: readonly string[],
  options: Intl.ListFormatOptions = { style: "long", type: "conjunction" },
): string {
  return new Intl.ListFormat(intl(locale), options).format(items);
}

/** The plural rule a count takes in the visited language ("one", "few", "other" …). */
export function sitePlural(locale: SiteLocale | string, count: number): Intl.LDMLPluralRule {
  return new Intl.PluralRules(intl(locale)).select(count);
}

/** A number in the visited language with Latin digits ("1,250", "7.5%"). */
export function siteNumber(
  locale: SiteLocale | string,
  value: number,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(intl(locale), options).format(value);
}

/**
 * A country or region's name in the visited language ("United Arab Emirates"), from its two-letter
 * code; the code itself when the runtime has no name for it. Named in the bare language tag (no
 * digits are involved in a name).
 */
export function siteRegionName(locale: SiteLocale | string, code: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

/**
 * The wall clock of an instant in a zone as parts (`year`, `month`, `day`, `hour`, `minute`: two
 * digits, 24-hour). Read in en-GB, whose parts are the same Latin digits in every zone; a zone the
 * runtime does not know throws, as Intl does.
 */
export function zonedWallParts(now: When, timeZone: string): Intl.DateTimeFormatPart[] {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
}

/** The calendar day of an instant in a zone, `YYYY-MM-DD` (en-CA writes it so); throws on an unknown zone. */
export function zonedDay(now: When, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
}
