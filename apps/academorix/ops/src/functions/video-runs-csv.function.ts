// Academorix file contract:
// Purpose: the Ops "Export the runs" file: the newest video analysis runs as CSV, one row per run.
// Boundary: pure text; counts, words, stable error codes, GPU seconds and an estimate in US$: no athlete, no video, no error text; a cell that could run as a formula is quoted safely.
// Runtime: browser
// Governing contract: apps/academorix/help/src/internal/adr/0041-video-analysis-pipeline.md

import type { VideoRun } from "@academorix/api";

import { csvCell } from "./website/activity.function.ts";

/** The columns, in order. */
export const VIDEO_RUNS_CSV_HEAD = [
  "run",
  "academy",
  "runner",
  "state",
  "error_code",
  "gpu_seconds",
  "estimated_cost_usd",
  "started",
  "finished",
] as const;

/** Micro-US$ as a decimal US$ string with four places ("0.2852"): an estimate, never a bill. */
export const usdFromMicros = (micros: number): string => (micros / 1_000_000).toFixed(4);

/** One row per run, newest first as given. */
export function videoRunsCsv(runs: readonly VideoRun[]): string {
  const rows = runs.map((r) =>
    [
      r.jobId,
      r.name || r.tenantId,
      r.runner,
      r.status,
      r.errorCode ?? "",
      String(r.gpuSeconds),
      // A run whose runner has no price yet (the CPU job) leaves the cell empty, never 0.
      r.estimatedCostMicros === null ? "" : usdFromMicros(r.estimatedCostMicros),
      r.createdAt,
      r.finishedAt ?? "",
    ]
      .map(csvCell)
      .join(","),
  );
  return [VIDEO_RUNS_CSV_HEAD.join(","), ...rows].join("\n");
}
