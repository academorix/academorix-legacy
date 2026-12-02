/*
 * Date, time and number formatting for the console, driven by the person's preference
 * (spec 051 D4; R1-117). Only pure relative imports: `scripts/*.test.mjs` runs it directly.
 * Re-exported from `./format`. These are display formatters: CSV and other exports must not use
 * `formatNumber` / `formatDate` for their cells (they keep a plain decimal point and ISO dates).
 */
import { numberLocaleFor, type NumberStyle } from "../../functions/number-format.function.ts";

/**
 * The person's date / time / zone preference (spec 051 D4), set by `PreferencesProvider`.
 * `locale` writes the UI locale's own style, 24-hour: "Oct 12, 2026" in US English, "12 Oct 2026"
 * in an en-GB session (the region comes from `lib/format-region.ts`). A plain calendar date
 * (YYYY-MM-DD) is never shifted by the zone; only timestamps are.
 */
export interface FormatOptions {
  dateFormat: "locale" | "d-mon-y" | "dmy" | "mdy" | "ymd";
  timeFormat: "locale" | "h12" | "h24";
  /** "academy" (the academy's own zone, `setAcademyZone`), "device" (this device's) or an IANA zone. */
  timezone: string;
  /** How numbers are written for this person; `locale` follows the language (and Digits). */
  numberFormat: NumberStyle;
}

let options: FormatOptions = {
  dateFormat: "locale",
  timeFormat: "locale",
  timezone: "academy",
  numberFormat: "locale",
};
// The academy's zone from the Member Config (its first region's); null until it is known, and
// then "academy" falls back to the device's zone.
let academyZone: string | null = null;
/** This device's zone, read locally; it is never sent anywhere. */
export const deviceZone = (): string => {
  try {
    return new Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
};
const zoneOf = (o: FormatOptions) =>
  o.timezone === "academy"
    ? (academyZone ?? undefined)
    : o.timezone === "device"
      ? deviceZone()
      : o.timezone;

// The UI's format locale (language + region + digits), set by `ConsoleI18n`.
let locale = "en";

function build(o: FormatOptions) {
  const timeZone = zoneOf(o);
  return {
    date: new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }),
    dateTz: new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone,
    }),
    numeric: new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric" }),
    numericTz: new Intl.DateTimeFormat(locale, {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      timeZone,
    }),
    shortDate: new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }),
    weekday: new Intl.DateTimeFormat(locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone,
    }),
    // `hourCycle`, not `hour12: false`: some engines read the latter as h24 and write midnight as 24:00.
    time: new Intl.DateTimeFormat(locale, {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: o.timeFormat === "h12" ? "h12" : "h23",
      timeZone,
    }),
    // "14 Nov 2026": day, month as a word, year, in the language's own month name.
    dmyText: new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }),
    dmyTextTz: new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone,
    }),
    month: new Intl.DateTimeFormat(locale, { month: "short" }),
    monthYear: new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }),
  };
}

let fmt = build(options);

/** The academy's zone when known, else null. */
export const getAcademyZone = (): string | null => academyZone;

/** "(GMT+02:00) Cairo": a zone with its current offset, in the UI language. */
export function zoneLabel(zone: string, uiLocale: string): string {
  const city = (zone.split("/").pop() ?? zone).replaceAll("_", " ");
  try {
    const off =
      new Intl.DateTimeFormat(uiLocale, { timeZone: zone, timeZoneName: "longOffset" })
        .formatToParts(new Date())
        .find((p) => p.type === "timeZoneName")?.value ?? "";
    return off ? `(${off}) ${city}` : city;
  } catch {
    return city;
  }
}

/**
 * Today's date (YYYY-MM-DD) in the academy's zone, the device's while that is not known yet. A
 * default date for a record the academy keeps (a clearance, an injury) is the academy's day, not
 * the browser's (lead verdict X11).
 */
export function academyToday(now: Date = new Date(), zone: string | null = academyZone): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone ?? deviceZone(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Called by `MemberConfigSync` with the academy's zone (null = not known: the device's). */
export function setAcademyZone(zone: string | null): void {
  if (zone === academyZone) return;
  academyZone = zone;
  fmt = build(options);
}

/** Called by `ConsoleI18n` when the language or digits choice changes. */
export function setFormatLocale(next: string): void {
  if (next === locale) return;
  locale = next;
  fmt = build(options);
  numbers.clear();
}

/** The `Intl` tag numbers use now: the language's, or the person's chosen style. */
const numberTag = () => numberLocaleFor(options.numberFormat, locale);

const numbers = new Map<string, Intl.NumberFormat>();
/**
 * A number for display (digits, grouping, decimal mark): the person's number style, else the UI
 * locale — never `toLocaleString("en")`. Not for CSV: exports use `plainNumber`.
 */
export function formatNumber(n: number, o: Intl.NumberFormatOptions = {}): string {
  const key = JSON.stringify(o);
  let f = numbers.get(key);
  if (!f) numbers.set(key, (f = new Intl.NumberFormat(numberTag(), o)));
  return f.format(n);
}
/** Basis points as a percentage: 1250 -> "12.5%". */
export const formatBps = (bps: number): string =>
  formatNumber(bps / 10_000, { style: "percent", maximumFractionDigits: 2 });
/** A date and time ("12 Oct 2026, 14:30") in the UI locale and the person's zone. */
export const formatDateTime = (iso: string): string => `${formatDate(iso)}, ${formatTime(iso)}`;

/**
 * A timestamp in a given IANA zone, in the UI locale (schedules, facilities). A time of day follows
 * the person's clock like `formatTime` (24-hour unless they chose 12-hour), unless the caller
 * names its own cycle.
 */
export function formatInZone(iso: string, timeZone: string, o: Intl.DateTimeFormatOptions): string {
  const cycle: Intl.DateTimeFormatOptions["hourCycle"] =
    o.hour !== undefined && o.hourCycle === undefined && o.hour12 === undefined
      ? options.timeFormat === "h12"
        ? "h12"
        : "h23"
      : undefined;
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    ...(cycle ? { hourCycle: cycle } : {}),
    ...o,
  }).format(new Date(iso));
}

/** A span of days ("9–15 Nov 2026") in the UI locale: the calendar's week heading. */
export function formatDayRange(from: Date, to: Date): string {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).formatRange(from, to);
}

/** A zone's short name at a moment ("GMT+4", "GST") in the UI locale, if the engine has one. */
export function formatZoneName(timeZone: string, at: Date): string | undefined {
  return new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: "short" })
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName")?.value;
}

/** What a caller may pass: the number style is optional (it then follows the UI language). */
type FormatInput = Omit<FormatOptions, "numberFormat"> & { numberFormat?: NumberStyle };

/** Called by `PreferencesProvider` whenever the preference changes. */
export function configureFormats(input: FormatInput): void {
  // A caller that does not name a number style follows the UI language.
  const next: FormatOptions = { ...input, numberFormat: input.numberFormat ?? "locale" };
  if (
    next.dateFormat === options.dateFormat &&
    next.timeFormat === options.timeFormat &&
    next.timezone === options.timezone &&
    next.numberFormat === options.numberFormat
  )
    return;
  options = {
    dateFormat: next.dateFormat,
    timeFormat: next.timeFormat,
    timezone: next.timezone,
    numberFormat: next.numberFormat,
  };
  fmt = build(options);
  numbers.clear();
}

/** `IsoDate` (YYYY-MM-DD) as a calendar date (time-zone safe); a full ISO timestamp as-is. */
const fromIsoDate = (d: string) => (d.length > 10 ? new Date(d) : new Date(`${d}T12:00:00`));

/** dd/mm/yyyy, mm/dd/yyyy or yyyy-mm-dd from a numeric formatter's parts. */
function numericDate(f: Intl.DateTimeFormat, date: Date, order: "dmy" | "mdy" | "ymd") {
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  if (order === "ymd") return `${p.year}-${p.month}-${p.day}`;
  return order === "dmy" ? `${p.day}/${p.month}/${p.year}` : `${p.month}/${p.day}/${p.year}`;
}

/** "14 Nov 2026" from a text-month formatter's parts (day, month word, year). */
function dmyText(f: Intl.DateTimeFormat, date: Date) {
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year}`;
}

export const formatDate = (d: string) => {
  const timestamp = d.length > 10;
  const date = fromIsoDate(d);
  if (options.dateFormat === "d-mon-y")
    return dmyText(timestamp ? fmt.dmyTextTz : fmt.dmyText, date);
  if (options.dateFormat === "locale") return (timestamp ? fmt.dateTz : fmt.date).format(date);
  return numericDate(timestamp ? fmt.numericTz : fmt.numeric, date, options.dateFormat);
};
/**
 * A date inside a sentence shown in another language than the page's (ACA-3020): a legal or consent
 * text in the approved English on an Arabic or Urdu page gets an English date ("1 Oct 2026"). The
 * page language's date would put a right-to-left month name inside the left-to-right sentence and
 * reorder its numbers ("1 2026 ،اکتوبر"). `lang` is the text's `t.langOf(key)`: null (the text is in
 * the page's language) writes `formatDate`'s date. Timestamps keep the person's zone.
 */
export function formatDateIn(d: string, lang: string | null): string {
  if (!lang) return formatDate(d);
  const timeZone = d.length > 10 ? zoneOf(options) : undefined;
  const parts = new Intl.DateTimeFormat(lang, {
    day: "numeric",
    month: "short",
    year: "numeric",
    numberingSystem: "latn",
    ...(timeZone ? { timeZone } : {}),
  }).formatToParts(fromIsoDate(d));
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year}`;
}
export const formatShortDate = (d: string) => fmt.shortDate.format(fromIsoDate(d));
export const formatWeekday = (d: Date) => fmt.weekday.format(d);
export const formatTime = (iso: string) => fmt.time.format(new Date(iso));
/** The date as `formatDate` writes it for the given choice, for the preview labels. */
export function previewDate(
  iso: string,
  style: FormatOptions["dateFormat"],
  uiLocale: string,
): string {
  const date = fromIsoDate(iso);
  if (style === "locale")
    return new Intl.DateTimeFormat(uiLocale, {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(date);
  const parts = {
    day: new Intl.DateTimeFormat(uiLocale, { day: "2-digit", month: "2-digit", year: "numeric" }),
    text: new Intl.DateTimeFormat(uiLocale, { day: "numeric", month: "short", year: "numeric" }),
  };
  return style === "d-mon-y" ? dmyText(parts.text, date) : numericDate(parts.day, date, style);
}

export const formatTimeRange = (from: string, to: string) =>
  `${formatTime(from)}–${formatTime(to)}`;
/** `YYYY-MM` → "Sep". */
export const formatMonth = (ym: string) => fmt.month.format(fromIsoDate(`${ym}-15`));
export const formatMonthYear = (ym: string) => fmt.monthYear.format(fromIsoDate(`${ym}-15`));
