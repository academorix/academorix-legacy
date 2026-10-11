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

function build(o: FormatOptions) {
  const timeZone = zoneOf(o);
  return {
    date: new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" }),
    dateTz: new Intl.DateTimeFormat("en", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone,
    }),
    numeric: new Intl.DateTimeFormat("en", { day: "2-digit", month: "2-digit", year: "numeric" }),
    numericTz: new Intl.DateTimeFormat("en", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      timeZone,
    }),
    shortDate: new Intl.DateTimeFormat("en", { day: "numeric", month: "short" }),
    weekday: new Intl.DateTimeFormat("en", {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone,
    }),
    time: new Intl.DateTimeFormat("en", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: o.timeFormat === "h12",
      timeZone,
    }),
    month: new Intl.DateTimeFormat("en", { month: "short" }),
    monthYear: new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }),
  };
}

let fmt = build(options);

/** Called by `MemberConfigSync` with the academy's zone (null = not known: the device's). */
export function setAcademyZone(zone: string | null): void {
  if (zone === academyZone) return;
  academyZone = zone;
  fmt = build(options);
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
