/*
 * "Not in the future" for a date a person picks (lead verdicts X11(a), FS-4). The console offers
 * the academy's own day (apps/academorix/console datetime.ts `academyToday`); a service that does not know the
 * academy's zone must never refuse it. The server's UTC day did: in the Gulf (UTC+4) today was
 * refused from 00:00 to 04:00. The latest calendar day anywhere is the day at UTC+14, so a date
 * after it is in the future for every academy, and the academy's today is never after it.
 */

const LATEST_OFFSET_MS = 14 * 3_600_000;

/** The latest calendar day anywhere on Earth right now, as YYYY-MM-DD. */
export function latestDayAnywhere(now: number = Date.now()): string {
  return new Date(now + LATEST_OFFSET_MS).toISOString().slice(0, 10);
}
