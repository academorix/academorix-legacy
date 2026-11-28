import { formatMoney as formatMoneyDomain, type Money } from "@academorix/domain";

import { languageOf } from "./rtl";

/** Western (0-9) or Arabic-Indic (٠-٩) digits. Western is the default everywhere. */
export type Digits = "latn" | "arab";
/** Gregorian, or the Umm al-Qura Hijri calendar (Saudi Arabia's civil Hijri calendar). */
export type CalendarSystem = "gregory" | "islamic-umalqura";

export interface FormatContext {
  /** The UI language ("ar", "en", "ar-SA" …). */
  locale: string;
  /**
   * The scope's region locale from its commercial settings ("en-AE", "ar-SA") or a bare
   * region ("AE"). Only its region is used — the language always follows the UI.
   */
  region?: string | null;
  timeZone?: string | null;
  digits?: Digits;
  calendar?: CalendarSystem;
  /**
   * Write dates in the Gregorian calendar even where Intl gives the language its own (Persian for
   * `fa`, Umm al-Qura for `ar-SA`). Off by default so existing apps keep what they show today.
   */
  gregorianOnly?: boolean;
}

const REGION = /^[A-Za-z]{2}$|^\d{3}$/;

/** "en-AE" → "AE", "AE" → "AE", "ar" → null (a lower-case bare subtag is a language). */
export function regionOf(tag: string | null | undefined): string | null {
  if (!tag) return null;
  const [first = "", ...rest] = tag.split(/[-_]/);
  if (rest.length === 0) return /^[A-Z]{2}$|^\d{3}$/.test(first) ? first : null;
  for (const p of rest) {
    if (p.length === 1) break; // an extension singleton ("u", "x") ends the region search
    if (REGION.test(p)) return p.toUpperCase();
  }
  return null;
}

/**
 * A region's name ("AE") in the reader's language ("United Arab Emirates", "الإمارات"), from the
 * platform's own data; null when it has none (an unknown code, or a reader the platform can't read).
 */
export function regionNameOf(code: string, reader: string): string | null {
  try {
    const name = new Intl.DisplayNames([reader], { type: "region", fallback: "none" }).of(code);
    return name && name.toUpperCase() !== code.toUpperCase() ? name : null;
  } catch {
    return null;
  }
}

/**
 * The BCP 47 tag every formatter uses: UI language + the scope's region + digits (+ calendar).
 * `{ locale: "ar", region: "en-SA" }` → "ar-SA-u-nu-latn". Unicode extension keys are sorted
 * (`ca` before `nu`), as BCP 47 requires.
 */
export function resolveFormatLocale(
  ctx: FormatContext,
  opts?: { calendar?: CalendarSystem | null },
): string {
  const lang = languageOf(ctx.locale);
  const region = regionOf(ctx.region) ?? regionOf(ctx.locale);
  const calendar = opts?.calendar === undefined ? ctx.calendar : opts.calendar;
  const ext: string[] = [];
  if (calendar && calendar !== "gregory") ext.push(`ca-${calendar}`);
  ext.push(`nu-${ctx.digits ?? "latn"}`);
  return `${lang}${region ? `-${region}` : ""}-u-${ext.join("-")}`;
}

export type DateStyle = "short" | "medium" | "long" | "full";

export interface Formatters {
  /** The resolved tag (`resolveFormatLocale`). */
  readonly locale: string;
  number(value: number, options?: Intl.NumberFormatOptions): string;
  percent(ratio: number, options?: Intl.NumberFormatOptions): string;
  /** Integer minor units → display, with the domain's `formatMoney` rules (exponent per currency, no ".00"). */
  money(value: Money): string;
  date(value: Date | number | string, style?: DateStyle | Intl.DateTimeFormatOptions): string;
  time(value: Date | number | string, options?: Intl.DateTimeFormatOptions): string;
  dateTime(value: Date | number | string, options?: Intl.DateTimeFormatOptions): string;
  /** Always the Hijri (Umm al-Qura) date, whatever the context's calendar. */
  hijri(value: Date | number | string, style?: DateStyle): string;
  /** "2 hours ago", "in 3 days", "yesterday" — the unit is picked from the distance. */
  relative(value: Date | number | string, now?: Date | number): string;
  list(items: readonly string[], type?: "conjunction" | "disjunction"): string;
}

const toDate = (v: Date | number | string) => (v instanceof Date ? v : new Date(v));

const cache = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();
function numberFormat(locale: string, o: Intl.NumberFormatOptions) {
  const key = `n|${locale}|${JSON.stringify(o)}`;
  let f = cache.get(key) as Intl.NumberFormat | undefined;
  if (!f) cache.set(key, (f = new Intl.NumberFormat(locale, o)));
  return f;
}
function dateFormat(locale: string, o: Intl.DateTimeFormatOptions) {
  const key = `d|${locale}|${JSON.stringify(o)}`;
  let f = cache.get(key) as Intl.DateTimeFormat | undefined;
  if (!f) cache.set(key, (f = new Intl.DateTimeFormat(locale, o)));
  return f;
}

const SECOND = 1000;
const UNITS: readonly [Intl.RelativeTimeFormatUnit, number, number][] = [
  // unit, size in ms, use while |diff| < limit (ms)
  ["second", SECOND, 45 * SECOND],
  ["minute", 60 * SECOND, 45 * 60 * SECOND],
  ["hour", 3600 * SECOND, 22 * 3600 * SECOND],
  ["day", 86400 * SECOND, 6 * 86400 * SECOND],
  ["week", 7 * 86400 * SECOND, 4 * 7 * 86400 * SECOND],
  ["month", 30 * 86400 * SECOND, 11 * 30 * 86400 * SECOND],
  ["year", 365 * 86400 * SECOND, Number.POSITIVE_INFINITY],
];

/** Picks the relative-time unit and signed value for a distance in ms. */
export function relativeUnit(diffMs: number): { value: number; unit: Intl.RelativeTimeFormatUnit } {
  const abs = Math.abs(diffMs);
  for (const [unit, size, limit] of UNITS) {
    if (abs < limit) return { value: Math.round(diffMs / size), unit };
  }
  return { value: Math.round(diffMs / (365 * 86400 * SECOND)), unit: "year" };
}

export function createFormatters(ctx: FormatContext): Formatters {
  const locale = resolveFormatLocale(ctx);
  const withCalendar = resolveFormatLocale(ctx, { calendar: ctx.calendar ?? null });
  // With `gregorianOnly`, dates are Gregorian unless the person chose Hijri (`calendar`).
  const dateLocale =
    ctx.gregorianOnly && !withCalendar.includes("-ca-")
      ? withCalendar.replace("-u-", "-u-ca-gregory-")
      : withCalendar;
  const tz = ctx.timeZone ? { timeZone: ctx.timeZone } : {};
  const dateOpts = (
    style: DateStyle | Intl.DateTimeFormatOptions | undefined,
  ): Intl.DateTimeFormatOptions =>
    typeof style === "object" ? { ...tz, ...style } : { ...tz, dateStyle: style ?? "medium" };

  return {
    locale,
    number: (v, o) => numberFormat(locale, o ?? {}).format(v),
    percent: (r, o) =>
      numberFormat(locale, { style: "percent", maximumFractionDigits: 0, ...o }).format(r),
    money: (m) => formatMoneyDomain(m, locale),
    date: (v, style) => dateFormat(dateLocale, dateOpts(style)).format(toDate(v)),
    time: (v, o) => dateFormat(dateLocale, { ...tz, timeStyle: "short", ...o }).format(toDate(v)),
    dateTime: (v, o) =>
      dateFormat(dateLocale, { ...tz, dateStyle: "medium", timeStyle: "short", ...o }).format(
        toDate(v),
      ),
    hijri: (v, style) =>
      dateFormat(
        resolveFormatLocale(ctx, { calendar: "islamic-umalqura" }),
        dateOpts(style),
      ).format(toDate(v)),
    relative(v, now = Date.now()) {
      const d = toDate(v);
      // Hermes builds without Intl.RelativeTimeFormat get the absolute date instead.
      if (typeof Intl.RelativeTimeFormat !== "function")
        return dateFormat(dateLocale, dateOpts("medium")).format(d);
      const { value, unit } = relativeUnit(d.getTime() - toDate(now).getTime());
      return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(value, unit);
    },
    list(items, type = "conjunction") {
      if (typeof Intl.ListFormat !== "function") return items.join(", ");
      return new Intl.ListFormat(locale, { type }).format(items);
    },
  };
}
