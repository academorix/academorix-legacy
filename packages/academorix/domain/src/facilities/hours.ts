/**
 * Opening hours and the interval arithmetic facilities are built on. Hours are
 * academy-local wall time ("06:00–22:00"); everything is compared as UTC
 * instants after `zonedWallToUtc`, so a DST night doesn't shift a booking.
 */
import type { Iso, IsoDate } from "../core/ids";
import { zonedWallToUtc } from "../scheduling/timezone";

/** 0 = Sunday … 6 = Saturday (the same numbering as `Date#getUTCDay`). */
export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export const WEEKDAYS: readonly DayOfWeek[] = [0, 1, 2, 3, 4, 5, 6];
export const WEEKDAY_LABEL: Readonly<Record<DayOfWeek, string>> = {
  0: "Sun",
  1: "Mon",
  2: "Tue",
  3: "Wed",
  4: "Thu",
  5: "Fri",
  6: "Sat",
};

/** Monday–Friday. */
export const WEEKDAY_SET: readonly DayOfWeek[] = [1, 2, 3, 4, 5];

/** One open interval of a day. `close` may be `"24:00"` (open until midnight). */
export interface OpeningInterval {
  open: string;
  close: string;
}

/** Seven entries, index = weekday; an empty day is closed. */
export type WeeklyHours = readonly (readonly OpeningInterval[])[];

/** 06:00–22:00 every day — what a new facility starts with. */
export const DEFAULT_OPENING_HOURS: WeeklyHours = WEEKDAYS.map(() => [
  { open: "06:00", close: "22:00" },
]);

const HHMM = /^(?:([01]\d|2[0-3]):([0-5]\d)|24:00)$/;
const MINUTE = 60_000;

export const isClockTime = (v: string): boolean => HHMM.test(v);

/** Minutes since midnight for `HH:mm` (`24:00` → 1440). */
export function clockMinutes(v: string): number {
  if (!isClockTime(v)) throw new RangeError(`"${v}" is not a time (HH:mm)`);
  return Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));
}

/** Null when valid, otherwise the first problem ("Tue: opens after it closes"). */
export function validateOpeningHours(hours: WeeklyHours): string | null {
  if (hours.length !== 7) return "Opening hours need all seven days";
  for (const d of WEEKDAYS) {
    const day = [...hours[d]!].sort((a, b) => a.open.localeCompare(b.open));
    for (const i of day) {
      if (!isClockTime(i.open) || !isClockTime(i.close) || i.open === "24:00")
        return `${WEEKDAY_LABEL[d]}: use HH:mm times`;
      if (clockMinutes(i.close) <= clockMinutes(i.open))
        return `${WEEKDAY_LABEL[d]}: ${i.open} must be before ${i.close}`;
    }
    for (let k = 1; k < day.length; k++)
      if (clockMinutes(day[k]!.open) < clockMinutes(day[k - 1]!.close))
        return `${WEEKDAY_LABEL[d]}: opening intervals overlap`;
  }
  return null;
}

/** "06:00–22:00", "Closed", "06:00–12:00, 16:00–22:00". */
export function describeDay(intervals: readonly OpeningInterval[]): string {
  return intervals.length ? intervals.map((i) => `${i.open}–${i.close}`).join(", ") : "Closed";
}

/**
 * Copies one day's hours to one or more other days. Returns a new WeeklyHours
 * array; the input is never mutated. Days in `to` that match `from` are ignored.
 */
export function copyDayHours(
  hours: WeeklyHours,
  from: DayOfWeek,
  to: readonly DayOfWeek[],
): WeeklyHours {
  const sourceIntervals = hours[from] ?? [];
  return hours.map((day, i) =>
    to.includes(i as DayOfWeek) && i !== from ? sourceIntervals : day,
  ) as WeeklyHours;
}

// --- dates -------------------------------------------------------------------------------

export function weekdayOf(date: IsoDate): DayOfWeek {
  return new Date(`${date}T12:00:00Z`).getUTCDay() as DayOfWeek;
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Every date from `from` to `to`, inclusive. */
export function datesBetween(from: IsoDate, to: IsoDate): IsoDate[] {
  const out: IsoDate[] = [];
  for (let d = from; d <= to && out.length < 1000; d = addDays(d, 1)) out.push(d);
  return out;
}

// --- spans (UTC epoch ms, half-open [start, end)) ----------------------------------------

export type Span = readonly [number, number];

export const spanOf = (start: Iso | Date, end: Iso | Date): Span => [
  new Date(start).getTime(),
  new Date(end).getTime(),
];

/** Sorted, non-overlapping, touching spans joined. */
export function mergeSpans(spans: readonly Span[]): Span[] {
  const sorted = spans.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export function intersectSpans(a: readonly Span[], b: readonly Span[]): Span[] {
  const x = mergeSpans(a);
  const y = mergeSpans(b);
  const out: Span[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    const lo = Math.max(x[i]![0], y[j]![0]);
    const hi = Math.min(x[i]![1], y[j]![1]);
    if (hi > lo) out.push([lo, hi]);
    if (x[i]![1] < y[j]![1]) i++;
    else j++;
  }
  return out;
}

export function subtractSpans(a: readonly Span[], b: readonly Span[]): Span[] {
  let rest = mergeSpans(a);
  for (const [bs, be] of mergeSpans(b))
    rest = rest.flatMap(([s, e]): Span[] => {
      if (be <= s || bs >= e) return [[s, e]];
      const parts: Span[] = [];
      if (bs > s) parts.push([s, bs]);
      if (be < e) parts.push([be, e]);
      return parts;
    });
  return rest;
}

export const spanMinutes = (spans: readonly Span[]): number =>
  Math.round(mergeSpans(spans).reduce((n, [a, b]) => n + (b - a), 0) / MINUTE);

// --- opening hours as instants ------------------------------------------------------------

/** The open spans of one local date. */
export function openSpansOn(hours: WeeklyHours, date: IsoDate, timeZone: string): Span[] {
  return (hours[weekdayOf(date)] ?? []).map((i): Span => {
    const start = zonedWallToUtc(`${date}T${i.open}`, timeZone).getTime();
    const end =
      i.close === "24:00"
        ? zonedWallToUtc(`${addDays(date, 1)}T00:00`, timeZone).getTime()
        : zonedWallToUtc(`${date}T${i.close}`, timeZone).getTime();
    return [start, end];
  });
}

/** Open spans for every date in [from, to] (inclusive, local dates). */
export function openSpans(
  hours: WeeklyHours,
  from: IsoDate,
  to: IsoDate,
  timeZone: string,
): Span[] {
  return mergeSpans(datesBetween(from, to).flatMap((d) => openSpansOn(hours, d, timeZone)));
}

/** True when [start, end) sits inside one continuous open period (midnight-spanning included). */
export function isOpenDuring(
  hours: WeeklyHours,
  start: Iso,
  end: Iso,
  timeZone: string,
  localDate: (instant: Iso) => IsoDate,
): boolean {
  const [s, e] = spanOf(start, end);
  const spans = openSpans(hours, addDays(localDate(start), -1), localDate(end), timeZone);
  return spans.some(([a, b]) => a <= s && e <= b);
}
