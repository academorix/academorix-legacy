import type { FixtureView } from "@academorix/api";

/*
 * Pure counts for the fixtures page's figures, from the rows already loaded (presentation only:
 * the server decides who may enter a result, `canEnterResult`; these only read it).
 */

/** A scheduled fixture of ours whose start has passed and has no result: the result is due. */
export const isResultDue = (f: FixtureView, now: number) =>
  f.status === "scheduled" && f.canEnterResult && Date.parse(f.startsAt) < now;

/** Scheduled fixtures that have not started yet. */
export const countUpcoming = (rows: readonly FixtureView[], now: number) =>
  rows.filter((f) => f.status === "scheduled" && Date.parse(f.startsAt) >= now).length;

export const countResultDue = (rows: readonly FixtureView[], now: number) =>
  rows.filter((f) => isResultDue(f, now)).length;

/** Completed fixtures that started in `month` ("2026-11"); `monthOf` maps a start to its month. */
export const countPlayedIn = (
  rows: readonly FixtureView[],
  month: string,
  monthOf: (startsAt: string) => string,
) => rows.filter((f) => f.status === "completed" && monthOf(f.startsAt) === month).length;
