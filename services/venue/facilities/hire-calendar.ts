import { localDateIn } from "@academorix/domain";

/*
 * The calendar year of a moment in a zone: the year of a quote's QT-<year>-NNNN number. The academy's zone is the one its
 * facilities are priced in (peak windows and the booking window use it too), so a quote made just after midnight there
 * is the new year's, whatever the UTC day. Pure, so the boundary is tested without a database.
 */
export function calendarYear(now: Date, timeZone: string): number {
  return Number(localDateIn(now, timeZone).slice(0, 4));
}
