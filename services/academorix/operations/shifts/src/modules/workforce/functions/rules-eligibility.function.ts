import { localDateOf } from "@academorix/domain";

import {
  containsWindow,
  datesBetween,
  minutesOfDay,
  weekdayOf,
  type DateRange,
  type MinuteWindow,
} from "./rules.function";

/*
 * Who can work a shift: the pure half (no I/O). `eligibility.ts` reads the rows and applies these.
 *
 * Availability semantics (one definition for the whole service; the leave worker's endpoints only
 * store the windows):
 *   - A day's windows are the date windows for that exact date when there are any, otherwise the
 *     weekly windows for its weekday (a date overrides the week, it never adds to it).
 *   - A window with `available: false` blocks any minute it covers.
 *   - When the day has windows with `available: true`, the shift's minutes on that day must lie
 *     inside their union (adjacent or overlapping windows count as one).
 *   - A day with no windows says nothing: the person is available.
 * A shift that crosses local midnight is checked day by day, in the academy's time zone.
 *
 * Exported signatures (keep this block current):
 *   interface AvailabilityWindow { kind; weekday; onDate; fromMinute; toMinute; available }
 *   interface DaySegment { date: string; from: number; to: number }   minutes of that local day
 *   shiftDaySegments(startsAt: Date, endsAt: Date, timeZone: string): DaySegment[]
 *   leaveRangeOfShift(startsAt: Date, endsAt: Date, timeZone: string): DateRange
 *   windowsForDate(windows, date: string): AvailabilityWindow[]
 *   segmentAvailable(windows, seg: DaySegment): boolean
 *   shiftAvailable(windows, startsAt: Date, endsAt: Date, timeZone: string): boolean
 */

export interface AvailabilityWindow {
  kind: "weekly" | "date";
  weekday: number | null;
  onDate: string | null;
  fromMinute: number;
  toMinute: number;
  available: boolean;
}

export interface DaySegment {
  date: string;
  from: number;
  to: number;
}

/** The shift's local days with the minutes it covers on each (end rounded up to the minute). */
export function shiftDaySegments(startsAt: Date, endsAt: Date, timeZone: string): DaySegment[] {
  const last = new Date(endsAt.getTime() - 1);
  const dates = datesBetween(localDateOf(startsAt, timeZone), localDateOf(last, timeZone));
  return dates.map((date, i) => ({
    date,
    from: i === 0 ? minutesOfDay(startsAt, timeZone) : 0,
    to: i === dates.length - 1 ? minutesOfDay(last, timeZone) + 1 : 1440,
  }));
}

/** The local dates a shift touches, as an inclusive range (for the leave check). */
export function leaveRangeOfShift(startsAt: Date, endsAt: Date, timeZone: string): DateRange {
  const segs = shiftDaySegments(startsAt, endsAt, timeZone);
  return { from: segs[0]!.date, to: segs[segs.length - 1]!.date };
}

/** The windows that apply to a date: its own date windows, else the weekly ones of its weekday. */
export function windowsForDate(
  windows: readonly AvailabilityWindow[],
  date: string,
): AvailabilityWindow[] {
  const own = windows.filter((w) => w.kind === "date" && w.onDate === date);
  if (own.length > 0) return own;
  const weekday = weekdayOf(date);
  return windows.filter((w) => w.kind === "weekly" && w.weekday === weekday);
}

/** Minute windows merged where they overlap or touch, in order. */
function merged(list: readonly MinuteWindow[]): MinuteWindow[] {
  const out: MinuteWindow[] = [];
  for (const w of [...list].sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && w.from <= last.to) last.to = Math.max(last.to, w.to);
    else out.push({ from: w.from, to: w.to });
  }
  return out;
}

/** One day's part of a shift against the windows of that day (see the rules above). */
export function segmentAvailable(windows: readonly AvailabilityWindow[], seg: DaySegment): boolean {
  const day = windowsForDate(windows, seg.date);
  const blocked = day.some((w) => !w.available && w.fromMinute < seg.to && seg.from < w.toMinute);
  if (blocked) return false;
  const open = day.filter((w) => w.available);
  if (open.length === 0) return true;
  return merged(open.map((w) => ({ from: w.fromMinute, to: w.toMinute }))).some((w) =>
    containsWindow(w, { from: seg.from, to: seg.to }),
  );
}

/** Every local day of the shift passes `segmentAvailable`. */
export function shiftAvailable(
  windows: readonly AvailabilityWindow[],
  startsAt: Date,
  endsAt: Date,
  timeZone: string,
): boolean {
  return shiftDaySegments(startsAt, endsAt, timeZone).every((seg) =>
    segmentAvailable(windows, seg),
  );
}
