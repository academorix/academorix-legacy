/*
 * Date and time formatting for the console, driven by the person's preference (spec 051 D4).
 * No imports: `scripts/*.test.mjs` runs it directly. Re-exported from `./format`.
 */

/**
 * The person's date / time / zone preference (spec 051 D4), set by `PreferencesProvider`.
 * `locale` keeps the console's long-standing style ("Oct 12, 2026", 24-hour). A plain
 * calendar date (YYYY-MM-DD) is never shifted by the zone; only timestamps are.
 */
export interface FormatOptions {
  dateFormat: "locale" | "dmy" | "mdy" | "ymd";
  timeFormat: "locale" | "h12" | "h24";
  /** "academy" (the academy's own zone, `setAcademyZone`) or an IANA zone. */
  timezone: string;
}

let options: FormatOptions = { dateFormat: "locale", timeFormat: "locale", timezone: "academy" };
// The academy's zone from the Member Config (its first region's); null until it is known, and
// then "academy" falls back to the device's zone.
let academyZone: string | null = null;
const zoneOf = (o: FormatOptions) =>
  o.timezone === "academy" ? (academyZone ?? undefined) : o.timezone;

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
    time: new Intl.DateTimeFormat(locale, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: o.timeFormat === "h12",
      timeZone,
    }),
    month: new Intl.DateTimeFormat(locale, { month: "short" }),
    monthYear: new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }),
  };
}

let fmt = build(options);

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

const numbers = new Map<string, Intl.NumberFormat>();
/** A number in the UI locale (digits, grouping, decimal mark) — never `toLocaleString("en")`. */
export function formatNumber(n: number, o: Intl.NumberFormatOptions = {}): string {
  const key = JSON.stringify(o);
  let f = numbers.get(key);
  if (!f) numbers.set(key, (f = new Intl.NumberFormat(locale, o)));
  return f.format(n);
}
/** Basis points as a percentage: 1250 -> "12.5%". */
export const formatBps = (bps: number): string =>
  formatNumber(bps / 10_000, { style: "percent", maximumFractionDigits: 2 });
/** A date and time ("12 Oct 2026, 14:30") in the UI locale and the person's zone. */
export const formatDateTime = (iso: string): string => `${formatDate(iso)}, ${formatTime(iso)}`;

/** A timestamp in a given IANA zone, in the UI locale (schedules, facilities). */
export function formatInZone(iso: string, timeZone: string, o: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(locale, { timeZone, ...o }).format(new Date(iso));
}

/** Called by `PreferencesProvider` whenever the preference changes. */
export function configureFormats(next: FormatOptions): void {
  if (
    next.dateFormat === options.dateFormat &&
    next.timeFormat === options.timeFormat &&
    next.timezone === options.timezone
  )
    return;
  options = {
    dateFormat: next.dateFormat,
    timeFormat: next.timeFormat,
    timezone: next.timezone,
  };
  fmt = build(options);
}

/** `IsoDate` (YYYY-MM-DD) as a calendar date (time-zone safe); a full ISO timestamp as-is. */
const fromIsoDate = (d: string) => (d.length > 10 ? new Date(d) : new Date(`${d}T12:00:00`));

/** dd/mm/yyyy, mm/dd/yyyy or yyyy-mm-dd from a numeric formatter's parts. */
function numericDate(f: Intl.DateTimeFormat, date: Date, order: "dmy" | "mdy" | "ymd") {
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  if (order === "ymd") return `${p.year}-${p.month}-${p.day}`;
  return order === "dmy" ? `${p.day}/${p.month}/${p.year}` : `${p.month}/${p.day}/${p.year}`;
}

export const formatDate = (d: string) => {
  const timestamp = d.length > 10;
  const date = fromIsoDate(d);
  if (options.dateFormat === "locale") return (timestamp ? fmt.dateTz : fmt.date).format(date);
  return numericDate(timestamp ? fmt.numericTz : fmt.numeric, date, options.dateFormat);
};
export const formatShortDate = (d: string) => fmt.shortDate.format(fromIsoDate(d));
export const formatWeekday = (d: Date) => fmt.weekday.format(d);
export const formatTime = (iso: string) => fmt.time.format(new Date(iso));
export const formatTimeRange = (from: string, to: string) =>
  `${formatTime(from)}–${formatTime(to)}`;
/** `YYYY-MM` → "Sep". */
export const formatMonth = (ym: string) => fmt.month.format(fromIsoDate(`${ym}-15`));
export const formatMonthYear = (ym: string) => fmt.monthYear.format(fromIsoDate(`${ym}-15`));
