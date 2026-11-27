// Academorix file contract:
// Purpose: the arithmetic of the operator's runs view: one academy's grouped job counts become its row, and failures are tallied by stable code.
// Boundary: pure functions over the grouped rows the SQL returns; no database, no Encore; counts and seconds only.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: docs/adr/0041-video-analysis-pipeline.md

import type { VideoRunsAcademyWire } from "./operator-runs-wire";

/** One `GROUP BY status, runner, error_code` row of `video_jobs` (numbers arrive as text). */
export interface RunGroup {
  status: string;
  runner: string;
  error_code: string | null;
  runs: string;
  gpu_seconds: string;
  credits: string;
}

const isOpen = (g: RunGroup) => g.status === "queued" || g.status === "running";
const sum = (
  groups: readonly RunGroup[],
  pick: (g: RunGroup) => boolean,
  field: "runs" | "gpu_seconds" | "credits" = "runs",
) => groups.filter(pick).reduce((n, g) => n + Number(g[field]), 0);

/** An academy's row, or null when it had no run in the window. The name is filled in later. */
export function academyRow(
  tenantId: string,
  groups: readonly RunGroup[],
  microsPerHour = 0,
): VideoRunsAcademyWire | null {
  const runs = sum(groups, () => true);
  if (!runs) return null;
  return {
    tenantId,
    name: "",
    runs,
    succeeded: sum(groups, (g) => g.status === "succeeded"),
    failed: sum(groups, (g) => g.status === "failed"),
    open: sum(groups, isOpen),
    gpuSeconds: sum(groups, () => true, "gpu_seconds"),
    credits: sum(groups, () => true, "credits"),
    // The fake runner is never metered (allowance.ts `allowanceFor`).
    videosUsed: sum(groups, (g) => g.runner !== "fake" && g.status === "succeeded"),
    videosHeld: sum(groups, (g) => g.runner !== "fake" && isOpen(g)),
    // The fake runner holds no GPU: its seconds are not costs.
    estimatedCostMicros: estimatedCostMicros(
      sum(groups, (g) => g.runner !== "fake", "gpu_seconds"),
      microsPerHour,
    ),
  };
}

/** Add one academy's failed runs to the running tally by error code ("unknown" when none was recorded). */
export function tallyFailures(into: Map<string, number>, groups: readonly RunGroup[]): void {
  for (const g of groups)
    if (g.status === "failed") {
      const code = g.error_code ?? "unknown";
      into.set(code, (into.get(code) ?? 0) + Number(g.runs));
    }
}

/** GPU seconds as an estimated cost in micro-US$ (whole micro-dollars). */
export const estimatedCostMicros = (gpuSeconds: number, microsPerHour: number): number =>
  Math.round((Math.max(0, gpuSeconds) / 3600) * microsPerHour);

/** The UTC month `YYYY-MM` of a time. */
export const monthOf = (d: Date): string => d.toISOString().slice(0, 7);

/** The first instant of that UTC month. */
export const monthStart = (d: Date): Date =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));

/** The last `n` UTC days up to and including `now`, oldest first, each with its runs (0 when none). */
export function perDaySeries(
  counts: ReadonlyMap<string, number>,
  now: Date,
  n = 14,
): { day: string; runs: number }[] {
  const out: { day: string; runs: number }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const day = new Date(now.getTime() - i * 86_400_000).toISOString().slice(0, 10);
    out.push({ day, runs: counts.get(day) ?? 0 });
  }
  return out;
}
