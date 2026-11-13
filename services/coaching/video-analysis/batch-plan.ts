import type { VideoJobSpec } from "./runner";

/*
 * The batch runner's timing and the spec the worker gets (ADR 0045). Pure: batch-runner.ts and
 * pipeline.ts both use it.
 */

/** Batch stops an attempt after about 3x the video's length (at least 15 minutes). */
export const attemptSeconds = (durationS: number | null | undefined) =>
  Math.max(900, 3 * (durationS && durationS > 0 ? durationS : 7200));
/** Time a job may wait for a GPU (spot capacity, instance boot, image pull). */
export const QUEUE_ALLOWANCE_S = 2 * 3600;
/** Our deadline: the queue allowance plus two attempts (one spot interruption retried). */
export const deadlineFor = (now: Date, durationS: number | null | undefined) =>
  new Date(now.getTime() + (QUEUE_ALLOWANCE_S + 2 * attemptSeconds(durationS)) * 1000);

/** What the worker gets back at start: the spec without the academy or a local path. */
export function workerSpecOf(spec: VideoJobSpec): Record<string, unknown> {
  const {
    tenantId: _t,
    videoPath: _v,
    ...rest
  } = spec as VideoJobSpec & {
    tenantId?: string;
    videoPath?: string;
  };
  return rest as Record<string, unknown>;
}
