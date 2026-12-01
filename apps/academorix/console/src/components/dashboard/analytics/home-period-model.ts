// Academorix file contract:
// Purpose: the Home head's period picker ("This term") for the academy overview: which choices it offers and how each one narrows the charts' own periods.
// Boundary: pure functions only; it narrows what the overview read already returns (the charts slice the series), it is never sent to the server and never widens it.
// Runtime: node --test

/** The picker's choices: the term (each chart keeps its own period), then two shorter looks. */
export type HomePeriodId = "term" | "eightWeeks" | "fourWeeks";

/** The picker's order; the first is the default. */
export const HOME_PERIOD_IDS: readonly HomePeriodId[] = ["term", "eightWeeks", "fourWeeks"];

/** The term: nothing is narrowed, so each chart shows the period its own setting names (the full series by default). */
export const DEFAULT_HOME_PERIOD: HomePeriodId = "term";

/** The period choices of the attendance chart (weeks) and the revenue chart (months). */
export type HomeWeeks = "4" | "8" | "12";
export type HomeMonths = "3" | "6";

/** What a shorter look means for each chart. Revenue has nothing shorter than three months. */
const NARROWED: Record<Exclude<HomePeriodId, "term">, { weeks: HomeWeeks; months: HomeMonths }> = {
  eightWeeks: { weeks: "8", months: "3" },
  fourWeeks: { weeks: "4", months: "3" },
};

/** Read a choice; anything unknown is the term. */
export function readHomePeriod(value: unknown): HomePeriodId {
  return HOME_PERIOD_IDS.find((id) => id === value) ?? DEFAULT_HOME_PERIOD;
}

const weeksNum = (w: HomeWeeks) => Number(w);
const monthsNum = (m: HomeMonths) => Number(m);

/**
 * The weeks the attendance chart shows: the picker's, but never more than the chart's own setting
 * (the picker narrows, it does not widen what the person chose for the chart).
 */
export function periodWeeks(period: HomePeriodId, own: HomeWeeks): HomeWeeks {
  if (period === "term") return own;
  const narrowed = NARROWED[period].weeks;
  return weeksNum(narrowed) < weeksNum(own) ? narrowed : own;
}

/** The months the revenue chart shows, by the same rule. */
export function periodMonths(period: HomePeriodId, own: HomeMonths): HomeMonths {
  if (period === "term") return own;
  const narrowed = NARROWED[period].months;
  return monthsNum(narrowed) < monthsNum(own) ? narrowed : own;
}
