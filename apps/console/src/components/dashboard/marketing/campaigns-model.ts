import type { CampaignResults } from "@academorix/domain";

/*
 * Pure rules for the campaign list, detail and report screens (row 12.31).
 * No React, no I/O: node:test covers them.
 */

type Counts = Pick<CampaignResults, "sent" | "delivered" | "failed" | "skipped" | "unsubscribed">;

/** Sends the server could not deliver or chose to skip: the list shows them, never hides them. */
export function problemCount(r: Pick<Counts, "failed" | "skipped">): number {
  return Math.max(0, r.failed) + Math.max(0, r.skipped);
}

/** "warning" when anything failed, "review" when only skips, null when clean. */
export function resultsAttention(
  r: Pick<Counts, "failed" | "skipped">,
): "warning" | "review" | null {
  if (r.failed > 0) return "warning";
  if (r.skipped > 0) return "review";
  return null;
}

/** Share 0..1 of `part` in `whole`; 0 when `whole` is 0 (never NaN). */
export function rate(part: number, whole: number): number {
  return whole > 0 ? Math.min(1, Math.max(0, part / whole)) : 0;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export type MonthRangeProblem = "from-invalid" | "to-invalid" | "order" | null;

/** Empty = open end (server default). A typed month must be YYYY-MM; from may not follow to. */
export function monthRangeProblem(from: string, to: string): MonthRangeProblem {
  if (from && !MONTH.test(from)) return "from-invalid";
  if (to && !MONTH.test(to)) return "to-invalid";
  if (from && to && from > to) return "order";
  return null;
}
