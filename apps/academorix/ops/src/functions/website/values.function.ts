import { currencyExponent, formatMoney, money } from "@academorix/domain";
import type { AmountsWire, AmountWire, WebsiteLocale } from "@academorix/api";

import { DEFAULT_REASON_RULE, reasonOkFor, type ReasonRule } from "../reason-rule.function.ts";

/*
 * Ops > Website, the plain values (no React, no icons, so a test can load it): the three wording
 * languages, money as the endpoint wrote it, Dubai time and the reason rule. `format.ts`
 * re-exports all of it next to the state chips.
 *
 * Money: the backend sends every amount as integer minor units AND as a two-decimal string per
 * language ("AED 449.00"). The screens show that string (`amountText`); they never format a
 * number into a price, and never hard-code one.
 */

/* ------------------------------------------------------------------------------------------ */
/* The wording languages (the words an editor writes in Ops)                                  */
/* ------------------------------------------------------------------------------------------ */

/**
 * The languages an editor WRITES words in here (promotion copy, status notes, provider wording,
 * header button labels): English, Arabic and Russian. The site has fifteen languages
 * (`site-languages.ts`, used by every page-level status); each of the other twelve shows the English
 * words, so there is no tab for them.
 */
export const WORDING_LOCALES: readonly WebsiteLocale[] = ["en", "ar", "ru"];

/** A language in its own script (never a flag); the same whatever language Ops is in. */
export const LOCALE_NATIVE_NAME: Readonly<Record<WebsiteLocale, string>> = {
  en: "English",
  ar: "العربية",
  ru: "Русский",
};

export const isRtlLocale = (l: WebsiteLocale): boolean => l === "ar";

/** The placeholders a promotion sentence may hold (the contract's list). */
export const PROMOTION_PLACEHOLDERS: readonly string[] = [
  "{price}",
  "{list}",
  "{months}",
  "{plan}",
  "{places}",
  "{placesLeft}",
];

/** The lime tag is at most this many characters. */
export const PROMOTION_TAG_MAX = 24;

/* ------------------------------------------------------------------------------------------ */
/* Money, as the endpoint wrote it                                                            */
/* ------------------------------------------------------------------------------------------ */

const WIRE_LANGUAGES: readonly string[] = ["en", "ar", "ru"];

/** The language an amount's string is read in: the Ops language when the endpoint has it, else English. */
export const wireLanguage = (locale: string): WebsiteLocale =>
  (WIRE_LANGUAGES.includes(locale) ? locale : "en") as WebsiteLocale;

/** "AED 449.00" in the Ops language, from the endpoint's own string; an em dash when there is none. */
export function amountText(amount: AmountWire | null | undefined, locale: string): string {
  if (!amount) return "—";
  return amount.formatted[wireLanguage(locale)] ?? amount.formatted.en;
}

/** One currency out of a per-currency map (`AED` first when none is named). */
export function amountsText(
  amounts: AmountsWire | null | undefined,
  locale: string,
  currency: "AED" | "SAR" | "USD" = "AED",
): string {
  if (!amounts) return "—";
  return amountText(amounts[currency] ?? Object.values(amounts)[0], locale);
}

/**
 * Integer minor units as the amount the wire strings show: the currency code and the currency's own
 * decimals, always ("AED 349.00", never "$42" or "AED 349"). One path, built on `formatMoney`
 * (AGENTS.md rule 3): it supplies the grouping and the exponent; this adds the code (the Ops text
 * names the currency in every price, in every currency) and its place (after the number in Arabic,
 * as the endpoint's own strings do). `formatMoney` on this branch still drops the decimals of a whole
 * amount, so they are padded back; the domain package on `build/integrate` always prints them and
 * the padding is then a no-op. Used where the screen holds only a number (a price cell, a before /
 * after diff) and not the endpoint's string.
 */
export function minorAmountText(minor: number, currency: string, locale: string): string {
  // Latin digits and a "." decimal whatever the Ops language (the owner's price rule).
  const number = formatMoney(money(minor, currency), "en").replace(/[^\d.,-]/g, "");
  const exponent = currencyExponent(currency);
  const fixed = number.includes(".") ? number : `${number}.${"0".repeat(exponent)}`;
  return locale === "ar" ? `${fixed} ${currency}` : `${currency} ${fixed}`;
}

/* ------------------------------------------------------------------------------------------ */
/* Dubai time                                                                                 */
/* ------------------------------------------------------------------------------------------ */

/** Everything an operator schedules is in Dubai time (UTC+4, no daylight saving). */
export const DUBAI_ZONE = "Asia/Dubai";
const DUBAI_OFFSET = "+04:00";

const cache = new Map<string, Intl.DateTimeFormat>();
function dubai(locale: string, o: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(o)}`;
  let f = cache.get(key);
  if (!f) cache.set(key, (f = new Intl.DateTimeFormat(locale, { timeZone: DUBAI_ZONE, ...o })));
  return f;
}

/** "7 Dec 2026" */
export const dubaiDate = (iso: string | Date, locale: string): string =>
  dubai(locale, { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));

/** "7 Dec" */
export const dubaiDay = (iso: string | Date, locale: string): string =>
  dubai(locale, { day: "numeric", month: "short" }).format(new Date(iso));

/** "14:05" (24-hour, as the boards show it) */
export const dubaiClock = (iso: string | Date, locale: string): string =>
  dubai(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

/** "7 Dec 2026, 23:59" */
export const dubaiDateTime = (iso: string | Date, locale: string): string =>
  `${dubaiDate(iso, locale)}, ${dubaiClock(iso, locale)}`;

/** "15 Nov, 08:10" (no year: this year's events) */
export const dubaiDayTime = (iso: string | Date, locale: string): string =>
  `${dubaiDay(iso, locale)}, ${dubaiClock(iso, locale)}`;

/** An ISO instant → the value of a `datetime-local` input, read as Dubai time ("2026-12-07T23:59"). */
export function toDubaiInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: DUBAI_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "00";
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}`;
}

/** A `datetime-local` value read as Dubai time → an ISO instant; null when empty or not a date. */
export function fromDubaiInput(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const d = new Date(`${value}:00${DUBAI_OFFSET}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/* ------------------------------------------------------------------------------------------ */
/* The reason rule                                                                            */
/* ------------------------------------------------------------------------------------------ */

export const REASON_MIN = DEFAULT_REASON_RULE.min;
export const REASON_MAX = DEFAULT_REASON_RULE.max;

/** A reason that fits the rule once trimmed (10 to 500 unless the platform says otherwise; the server checks again). */
export const reasonOk = (reason: string, rule: ReasonRule = DEFAULT_REASON_RULE): boolean =>
  reasonOkFor(rule, reason);
