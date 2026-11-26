/*
 * Pure helpers of the report page's period filter (R1-76): the default period of a report, when a
 * custom range may run, and what changing the period does to the range. Structural types, no
 * imports, so a node:test file can run it directly. The range rule mirrors the domain's
 * `reportRange` (a custom range is two days, the start on or before the end); the screen never
 * runs a report on a half-typed range.
 */

export interface RangeFilters {
  period: string;
  from?: string;
  to?: string;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A new report opens on six months for the two that read the long run, four weeks otherwise. */
export function defaultPeriod(key: string): "6m" | "4w" {
  return key === "revenue" || key === "retention" ? "6m" : "4w";
}

/**
 * What is wrong with a custom range, or null: `missing` while a day is still to be chosen (no
 * message yet, the report waits), `order` when the end is before the start (a message on the end
 * field). Any other period has no range to check.
 */
export function rangeProblem(f: RangeFilters): "missing" | "order" | null {
  if (f.period !== "custom") return null;
  const from = f.from ?? "";
  const to = f.to ?? "";
  if (!ISO_DAY.test(from) || !ISO_DAY.test(to)) return "missing";
  return from <= to ? null : "order";
}

/** True when the report may run: not a custom range, or a custom range of two days in order. */
export function isRangeReady(f: RangeFilters): boolean {
  return rangeProblem(f) === null;
}

/** The filters with another period; leaving "custom" forgets its two days. */
export function withPeriod<F extends RangeFilters>(f: F, period: F["period"]): F {
  return period === "custom" ? { ...f, period } : { ...f, period, from: undefined, to: undefined };
}
