import type { ListVisitTimesQuery, VisitTimeOutlier } from "@academorix/oversight-api";

/*
 * The office's review of time on site (wave 5, `can.reviewVisits`) as pure rules: which filter the address asks for,
 * the query that goes to the server, and the figures the table says. Time is about the visit against the usual time
 * of its checklist pack; nothing here is about where anyone was.
 */

export const OUTLIER_FILTERS: readonly VisitTimeOutlier[] = ["short", "long"];

export interface TimesView {
  outlier: VisitTimeOutlier | null;
}

/** What the address asks for; a word that is not a filter shows every visit. */
export function timesViewOf(params: { outlier: string | null }): TimesView {
  const found = OUTLIER_FILTERS.find((o) => o === params.outlier);
  return { outlier: found ?? null };
}

/** The query for the list: the filter, nothing else (the server owns the order and the page). */
export function timesQuery(view: TimesView): Omit<ListVisitTimesQuery, "cursor"> {
  return view.outlier ? { outlier: view.outlier } : {};
}

/** A ratio as a whole percent of the usual time (1 is 100), or `null` while nothing was on site yet. */
export function percentOfUsual(ratio: number | null): number | null {
  return ratio === null || !Number.isFinite(ratio) ? null : Math.round(ratio * 100);
}

/** The usual time of a pack in seconds, from its minutes. */
export const usualSeconds = (packMinutes: number): number => Math.max(0, packMinutes) * 60;
