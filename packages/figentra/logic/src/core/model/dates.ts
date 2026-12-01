/*
 * Calendar days and clock times. The zone-aware ones are the domain's (`localDateOf`, `utcToLocal`,
 * `wallInZone` ...), re-exported here so an app imports one place. "Today" for an academy is the
 * academy's day: `todayIn(zone)`, never `toISOString().slice(0, 10)`, which is the UTC day and is
 * yesterday after 20:00 in the Gulf.
 */
import { localDateOf } from "@academorix/domain";

export {
  addDays,
  daysBetween,
  isTimeZone,
  localDateOf,
  localTimeOf,
  toIsoDate,
  utcToLocal,
  wallInZone,
  zonedWallToUtc,
} from "@academorix/domain";

/** A whole number as two digits: 5 → "05". */
export const pad2 = (n: number): string => String(n).padStart(2, "0");

/** The device's own calendar day of a Date as `YYYY-MM-DD` (for a date picker, never for an academy's day). */
export function localIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** The calendar day it is now in `timeZone` (the academy's zone), as `YYYY-MM-DD`. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  return localDateOf(now, timeZone);
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** "17:30" → 1050; null when it is not a 24-hour `HH:mm`. */
export function hhmmToMinutes(hhmm: string): number | null {
  const m = HHMM.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** 1050 → "17:30"; null for a value outside one day (0 to 1439) or not a whole minute. */
export function minutesToHhmm(minutes: number): string | null {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1439) return null;
  return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
}
