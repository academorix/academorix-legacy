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
