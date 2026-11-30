/*
 * Small pure helpers shared by the role tool set's rule files (ACA-2722): the page cap, first
 * names, percentages from 0–1 ratios and the academy's local day. No Encore, no I/O.
 */

/** At most this many rows in one tool answer (ACA-2746: pages of at most 50 rows). */
export const PAGE_MAX = 50;

/** The first word of a name: people are named by first name only, never in full. */
export const firstName = (full: string | null | undefined): string =>
  (full ?? "").trim().split(/\s+/)[0] ?? "";

/** A 0–1 ratio as a whole percent (reports' rates are ratios), or null. */
export const percentOf = (ratio: number | null | undefined): number | null =>
  ratio === null || ratio === undefined || !Number.isFinite(ratio) ? null : Math.round(ratio * 100);

/** A time-zone name Intl accepts, or UTC. */
export function zoneOrUtc(timeZone: string | null | undefined): string {
  if (!timeZone) return "UTC";
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone }).resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}

/** The calendar day (YYYY-MM-DD) of an instant in a time zone. */
export function localDay(iso: string, timeZone: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zoneOrUtc(timeZone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(t));
}

/** Whole days from one calendar day to another (never negative). */
export function daysBetween(fromDay: string, toDay: string): number {
  const a = Date.parse(`${fromDay.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toDay.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.floor((b - a) / 86_400_000));
}
