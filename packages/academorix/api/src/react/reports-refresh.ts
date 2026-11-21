import type { QueryClient } from "@tanstack/react-query";

import { reportKeys } from "./reports";

/*
 * Refresh the reports and dashboards after a money write (ACA-1917). The figures (the finance dashboard's
 * "collected", the KPI tiles, the roll-up) are built by the reports service from the commerce events, which
 * reach it a moment AFTER the write answers (outbox, then the subscriber). So one refetch right away can
 * still read the old figure; the dashboards are kept 60 s, so without a second look a cash payment
 * "does not move" the collected figure until the cache goes stale.
 *
 * `refreshReportsAfterMoney` invalidates the "reports" reads at once and again after each delay, so the
 * figure moves as soon as the projection has caught up (3 s, 10 s: typical and slow delivery). Only mounted
 * queries refetch; unmounted ones are marked stale and load fresh when opened. Returns a function that
 * cancels the pending looks (a test, or an unmount).
 */
export const REPORTS_REFRESH_DELAYS_MS: readonly number[] = [3_000, 10_000];

export function refreshReportsAfterMoney(
  qc: Pick<QueryClient, "invalidateQueries">,
  delays: readonly number[] = REPORTS_REFRESH_DELAYS_MS,
): () => void {
  void qc.invalidateQueries({ queryKey: reportKeys.all() });
  const timers = delays.map((ms) =>
    setTimeout(() => void qc.invalidateQueries({ queryKey: reportKeys.all() }), ms),
  );
  return () => timers.forEach((t) => clearTimeout(t));
}
