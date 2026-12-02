import { CalendarDate } from "@internationalized/date";

/**
 * A goal day ("YYYY-MM-DD", or the date part of an ISO date-time) as the calendar-only date the
 * Pro `DatePicker` works in — no time zone, so a day never shifts. Empty or malformed → undefined.
 */
export function toCalendarDay(iso: string | undefined): CalendarDate | undefined {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const day = new CalendarDate(y, mo, d);
  // CalendarDate constrains out-of-range parts (2026-02-30 → 02-28); reject instead of moving.
  return day.month === mo && day.day === d ? day : undefined;
}
