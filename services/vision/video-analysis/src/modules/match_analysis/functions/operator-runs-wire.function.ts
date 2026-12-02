// Academorix file contract:
// Purpose: the wire shapes of the operator's view of video analysis runs and their GPU time, shared with support, which serves it to the Ops app.
// Boundary: counts, words and ids of runs only: no athlete, no name of a person, no video, no error text beyond the stable code.
// Runtime: types only
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import type { FootageMinutePrice } from "../../video_analysis/functions/metering-rules.function";
import type { VideoFootageWire } from "../../../../../video-allowance/src/modules/video_allowance/functions/video-pool.function";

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
  /** Footage minutes metered on the runs (the catalogue's per-job rounding; the fake never). */
  footageMinutes: number;
  /** Those minutes at the owner's price per footage minute, integer minor units; null: no price set. */
  footageAmountMinor: number | null;
}

/** The runs of one kind of work across the academies in the window. */
export interface VideoRunsKindWire {
  /** match | highlights | skills | trial_analysis | trial_clips */
  kind: string;
  runs: number;
  footageMinutes: number;
  /** GPU seconds, or CPU seconds for the Doha job. */
  computeSeconds: number;
}

/** The rates the view used: both set by an operator, neither has a default. */
export interface VideoRunsRatesWire {
  /** The owner's price of a footage minute (integer minor units), or null: no price set. */
  footagePrice: FootageMinutePrice | null;
  /** The CPU job's cost per job-hour in micro-US$, or null: CPU runs are not priced. */
  cloudRunMicrosPerHour: number | null;
}

/** One run, newest first: what ran, how it ended, how long the GPU held it. */
export interface VideoRunWire {
  jobId: string;
  tenantId: string;
  name: string;
  /** fake | rfdetr | batch | cloudrun */
  runner: string;
  /** match | highlights | skills | trial_analysis | trial_clips */
  kind: string;
  /** Footage minutes the run is metered for (0 for the fake and for work on metered footage). */
  footageMinutes: number;
  /** queued | running | succeeded | failed */
  status: string;
  /** The stable error code of a failed run (runner_failed, invalid_result, timeout …), else null. */
  errorCode: string | null;
  attempts: number;
  gpuSeconds: number;
  /** An estimate in micro-US$ from the compute seconds; null while the runner has no rate (cloudrun). */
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
  /** Footage minutes metered this month, across the academies. */
  footageMinutes: number;
  /** Those minutes at the owner's price, integer minor units; null while no price is set. */
  footageAmountMinor: number | null;
  /** The last 14 days, oldest first: `YYYY-MM-DD` and the runs started that day. */
  perDay: { day: string; runs: number }[];
}

export interface VideoOperatorRunsWire {
  month: VideoRunsMonthWire;
  /** The window in days. */
  days: number;
  academies: VideoRunsAcademyWire[];
  /** Runs, footage minutes and compute seconds per kind of work in the window. */
  kinds: VideoRunsKindWire[];
  failures: VideoRunFailureWire[];
  recent: VideoRunWire[];
  rates: VideoRunsRatesWire;
  /**
   * Footage hours per academy this month, in videos (ai, V21): who is close to or past the plan's
   * videos. Null when the allowance could not be read just now.
   */
  footage: VideoFootageWire | null;
}
