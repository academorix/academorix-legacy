import { bindMoneyLocale } from "@academorix/domain";
import { createI18n, type Digits } from "@academorix/i18n";
import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions/locales";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { MOBILE_CATALOGS } from "./catalogs.function";

import {
  dateByPref,
  DEFAULT_FORMAT_PREFS,
  numberIntl,
  prefsKey,
  type FormatPrefs,
} from "@/src/functions/format-preferences.function";

/*
 * Date / time / relative helpers shared by the screens. They are plain functions (no hook), so
 * they read the app language from a module-level binding that `AppI18n` updates on every render
 * (`bindFormatLocale`) — before any screen below it renders. English keeps its en-GB ordering.
 */

interface Env {
  /** Intl tag for dates and numbers. */
  intl: string;
  t: (key: AcademorixMessageKey, values?: Record<string, string | number>) => string;
  /** A catalogue line by a key built at run time, or `fallback` when there is none. */
  dynamic: (key: string, fallback: string, values?: Record<string, string | number>) => string;
  /** The catalog language ("en", "ar", "ru"). */
  lang: string;
}

const envCache = new Map<string, Env>();

function makeEnv(locale: AcademorixLocale, digits: Digits): Env {
  const lang = ACADEMORIX_LOCALES.get(locale).catalog;
  const i18n = createI18n<AcademorixLocale, AcademorixMessageKey>({
    locales: ACADEMORIX_LOCALES,
    catalogs: MOBILE_CATALOGS,
    locale,
    digits,
  });
  return {
    lang,
    intl: lang === "en" ? `en-GB-u-nu-${digits}` : `${lang}-u-nu-${digits}`,
    t: i18n.t as Env["t"],
    dynamic: i18n.t.dynamic,
  };
}

let env: Env = makeEnv(ACADEMORIX_LOCALES.defaultLocale, "latn");
let envKey = `${ACADEMORIX_LOCALES.defaultLocale}|latn`;
bindMoneyLocale(env.intl);

/** Called by `AppI18n` whenever the language or digits change. Idempotent and cheap. */
export function bindFormatLocale(locale: AcademorixLocale, digits: Digits): void {
  const key = `${locale}|${digits}`;
  if (key === envKey) return;
  let next = envCache.get(key);
  if (!next) envCache.set(key, (next = makeEnv(locale, digits)));
  env = next;
  envKey = key;
  // Money follows the language too (ACA-2127): the currency symbol is the language's, not "AED" everywhere.
  bindMoneyLocale(next.intl);
}

/** The Intl tag of the app language ("en" → en-GB). */
export const intlLocale = (): string => env.intl;

/** Translate a catalog key with the bound language (for helpers that are not hooks). */
export const tr: Env["t"] = (key, values) => env.t(key, values);

/** A catalogue line by a key built at run time (`error.code.<code>`), or `fallback`, in the bound language. */
export const trDynamic: Env["dynamic"] = (key, fallback, values) =>
  env.dynamic(key, fallback, values);

let prefs: FormatPrefs = DEFAULT_FORMAT_PREFS;

/** Called by `FormatPreferences` with the member's number and date choices (F2). Idempotent. */
export function bindFormatPreferences(next: FormatPrefs): void {
  if (prefsKey(next) !== prefsKey(prefs)) prefs = next;
}

/** A number in the app language's digits and the member's separator choice (1,234.5 · 1.234,5 · 1 234,5). */
export function formatNumber(n: number, o?: Intl.NumberFormatOptions): string {
  return n.toLocaleString(numberIntl(prefs.numberFormat, env.intl), o);
}

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/** "Today", "Tomorrow", "Yesterday", else "Sat 27 Sep". */
export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, now)) return tr("mobile.format.today");
  if (sameDay(d, tomorrow)) return tr("mobile.format.tomorrow");
  if (sameDay(d, yesterday)) return tr("mobile.format.yesterday");
  return d.toLocaleDateString(env.intl, { weekday: "short", day: "numeric", month: "short" });
}

export function time(iso: string): string {
  return new Date(iso).toLocaleTimeString(env.intl, { hour: "2-digit", minute: "2-digit" });
}

export function timeRange(startIso: string, endIso: string): string {
  return `${time(startIso)} – ${time(endIso)}`;
}

export function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString(env.intl, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

/** A date with its year, in the member's date choice (31/12/2026 · 12/31/2026 · 2026-12-31 · 31 Dec 2026), else the language's own. */
export function shortDate(isoDate: string): string {
  const d = new Date(isoDate.length === 10 ? `${isoDate}T12:00:00` : isoDate);
  return (
    dateByPref(d, prefs.dateFormat, env.intl) ??
    d.toLocaleDateString(env.intl, { day: "numeric", month: "short", year: "numeric" })
  );
}

/** Weekday + day number for a calendar tile. */
export function dateTile(iso: string): { weekday: string; day: string; month: string } {
  const d = new Date(iso);
  return {
    weekday: d.toLocaleDateString(env.intl, { weekday: "short" }).toLocaleUpperCase(env.lang),
    day: formatNumber(d.getDate(), { useGrouping: false }),
    month: d.toLocaleDateString(env.intl, { month: "short" }).toLocaleUpperCase(env.lang),
  };
}

/** "22 Sep": day + month, no year. */
export function dayMonth(d: Date): string {
  return d.toLocaleDateString(env.intl, { day: "numeric", month: "short" });
}

/** "Sat 27 Sep": weekday + day + month. */
export function weekdayDayMonth(d: Date): string {
  return d.toLocaleDateString(env.intl, { weekday: "short", day: "numeric", month: "short" });
}

/**
 * A date inside a sentence shown in another language than the page's (ACA-3020; the phone's twin of
 * the console's `formatDateIn`): a legal or consent line in the approved English on an Urdu or
 * Persian page gets an English date ("1 October 2026", Western digits). The page language's date
 * would put a right-to-left month name inside the left-to-right sentence and reorder its numbers.
 * `lang` is the sentence's `t.langOf(key)`; null (the sentence is in the page's language) returns
 * `own(value)`, the screen's own date. The phone's zone is the person's, as for every other date here.
 */
export function formatDateIn(
  value: Date | number | string,
  lang: string | null,
  own: (value: Date | number | string) => string,
): string {
  if (!lang) return own(value);
  const parts = new Intl.DateTimeFormat(lang, {
    day: "numeric",
    month: "long",
    year: "numeric",
    numberingSystem: "latn",
  }).formatToParts(value instanceof Date ? value : new Date(value));
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year}`;
}

/** Any date / time in the app language (en keeps en-GB ordering). */
export function formatDate(d: Date | number, o: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(env.intl, o).format(d);
}

export function relativeFromNow(iso: string, now = new Date()): string {
  const mins = Math.round((new Date(iso).getTime() - now.getTime()) / 60_000);
  const abs = Math.abs(mins);
  if (abs < 1) return tr("mobile.format.justNow");
  const future = mins >= 0;
  if (abs < 60) {
    return tr(future ? "mobile.format.inMinutes" : "mobile.format.minutesAgo", {
      n: formatNumber(abs),
    });
  }
  if (abs < 1440) {
    return tr(future ? "mobile.format.inHours" : "mobile.format.hoursAgo", {
      n: formatNumber(Math.round(abs / 60)),
    });
  }
  return tr(future ? "mobile.format.inDays" : "mobile.format.daysAgo", {
    n: formatNumber(Math.round(abs / 1440)),
  });
}

export function greeting(now = new Date()): string {
  const h = now.getHours();
  return tr(
    h < 12
      ? "mobile.format.goodMorning"
      : h < 18
        ? "mobile.format.goodAfternoon"
        : "mobile.format.goodEvening",
  );
}
