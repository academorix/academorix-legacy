/*
 * Pure helpers of the report charts (R1-76): chart rows from a report's data, the figure a
 * one-sentence summary names, and the shade of a cohort cell. Structural types, no imports, so a
 * node:test file can run it directly. Money stays in integer minor units (the chart formats it);
 * a rate stays a 0 to 1 share; a missing figure stays null (a gap, never a zero).
 */

export interface MonthFigures {
  /** `YYYY-MM`. */
  month: string;
  invoicedMinor: number;
  collectedMinor: number;
}

export interface BucketFigures {
  id: string;
  /** English fallback from the domain; the screen names a bucket through its own key. */
  label: string;
  amountMinor: number;
  count: number;
}

export interface ChurnFigures {
  month: string;
  churnRate: number | null;
}

export interface RevenueRow {
  [key: string]: string | number;
  month: string;
  invoiced: number;
  collected: number;
}

export interface BucketRow {
  [key: string]: string | number;
  bucket: string;
  amount: number;
}

export interface RateRow {
  [key: string]: string | number | null;
  name: string;
  rate: number | null;
}

/** One pair of figures per month, in the order the server sent them; the name is the caller's. */
export function revenueRows(
  months: readonly MonthFigures[],
  name: (month: string) => string,
): RevenueRow[] {
  return months.map((m) => ({
    month: name(m.month),
    invoiced: m.invoicedMinor,
    collected: m.collectedMinor,
  }));
}

/** One bar per ageing bucket, oldest debt last as the server ordered them. */
export function bucketRows(
  buckets: readonly BucketFigures[],
  name: (bucket: BucketFigures) => string,
): BucketRow[] {
  return buckets.map((b) => ({ bucket: name(b), amount: b.amountMinor }));
}

/** Invoices across every bucket (the sentence under the arrears chart). */
export function bucketInvoices(buckets: readonly BucketFigures[]): number {
  return buckets.reduce((sum, b) => sum + b.count, 0);
}

/** One bar per month of churn; a month nobody could leave in stays a gap (null), not 0%. */
export function churnRows(
  churn: readonly ChurnFigures[],
  name: (month: string) => string,
): RateRow[] {
  return churn.map((c) => ({ name: name(c.month), rate: c.churnRate }));
}

/** One bar per entity (a coach, a venue) with its share; a missing share stays a gap. */
export function rateRows<T>(
  rows: readonly T[],
  name: (row: T) => string,
  rate: (row: T) => number | null,
): RateRow[] {
  return rows.map((r) => ({ name: name(r), rate: rate(r) }));
}

/** True when at least one row has a figure to draw (an all-gap chart is an empty state). */
export function hasRates(rows: readonly RateRow[]): boolean {
  return rows.some((r) => r.rate !== null);
}

/** The row with the highest figure (the first one on a tie); null when none has a figure. */
export function topBy<T>(rows: readonly T[], value: (row: T) => number | null): T | null {
  let best: T | null = null;
  let high = Number.NEGATIVE_INFINITY;
  for (const r of rows) {
    const v = value(r);
    if (v !== null && v > high) {
      best = r;
      high = v;
    }
  }
  return best;
}

/** A horizontal chart's height: `perRow` for every bar, never below `min`. */
export function barsHeight(count: number, perRow = 44, min = 220): number {
  return Math.max(min, count * perRow);
}

/**
 * How much of the series colour a cohort cell mixes in, as a whole percent: a sequential shade
 * with the number always printed. `max` is the strongest tint a full cell gets, so the text on it
 * keeps its contrast. A cell with no figure has no shade.
 */
export function cohortShade(share: number | null | undefined, max = 45): number | null {
  if (share === null || share === undefined || Number.isNaN(share)) return null;
  return Math.round(Math.max(0, Math.min(1, share)) * max);
}
