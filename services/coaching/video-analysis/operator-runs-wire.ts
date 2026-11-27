// Academorix file contract:
// Purpose: the wire shapes of the operator's view of video analysis runs and their GPU time, shared with support, which serves it to the Ops app.
// Boundary: counts, words and ids of runs only: no athlete, no name of a person, no video, no error text beyond the stable code.
// Runtime: types only
// Governing contract: docs/adr/0041-video-analysis-pipeline.md

/** One academy's runs in the window. */
export interface VideoRunsAcademyWire {
  tenantId: string;
  /** The academy's name (tenancy, read per request). */
  name: string;
  runs: number;
  succeeded: number;
  failed: number;
  /** Queued or running now. */
  open: number;
  /** GPU seconds of the runs that finished or ran (cost tracking; the fake runner reports its own). */
  gpuSeconds: number;
  /** Credits recorded on the runs (0: a run is paid in Video Analytics videos, not credits). */
  credits: number;
  /** Videos the allowance paid for in the window: settled runs of a real runner (never the fake). */
  videosUsed: number;
  /** Videos held now for runs still open (reserved, settled or given back when the run ends). */
  videosHeld: number;
  /** GPU seconds x the GPU's hourly price, in micro-US$ (an estimate, not a bill); priced runners only. */
  estimatedCostMicros: number;
  /** Runs of a runner with no price yet (the CPU Cloud Run job), left out of the estimate. */
  unpricedRuns: number;
}

/** One run, newest first: what ran, how it ended, how long the GPU held it. */
export interface VideoRunWire {
  jobId: string;
  tenantId: string;
  name: string;
  /** fake | rfdetr | batch | cloudrun */
  runner: string;
  /** queued | running | succeeded | failed */
  status: string;
  /** The stable error code of a failed run (runner_failed, invalid_result, timeout …), else null. */
  errorCode: string | null;
  attempts: number;
  gpuSeconds: number;
  /** An estimate in micro-US$ from the GPU seconds; null while the runner has no price (cloudrun). */
  estimatedCostMicros: number | null;
  createdAt: string;
  finishedAt: string | null;
}

/** Why runs failed, by stable code, across the academies. */
export interface VideoRunFailureWire {
  errorCode: string;
  count: number;
}

/** The GPU spend of the current month (UTC) against the worker's budget, and runs per day. */
export interface VideoRunsMonthWire {
  /** YYYY-MM. */
  month: string;
  spendMicros: number;
  budgetMicros: number;
  /** The last 14 days, oldest first: `YYYY-MM-DD` and the runs started that day. */
  perDay: { day: string; runs: number }[];
}

export interface VideoOperatorRunsWire {
  month: VideoRunsMonthWire;
  /** The window in days. */
  days: number;
  academies: VideoRunsAcademyWire[];
  failures: VideoRunFailureWire[];
  recent: VideoRunWire[];
}
