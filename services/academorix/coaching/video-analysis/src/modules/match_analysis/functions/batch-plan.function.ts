import type { VideoJobSpec } from "../services/runner.service";

/*
 * The batch runner's timing and the spec the worker gets (ADR 0045). Pure: batch-runner.ts and
 * pipeline.ts both use it.
 */

/**
 * The runners whose work runs outside this service and reports back through the signed worker
 * callback (batch-runner.ts): AWS Batch (superseded, ADR 0045), the Doha CPU job on Cloud Run
 * (ADR 0073) and the EU GPU job on Cloud Run (ADR 0073 addendum). They share the open-job cap, the
 * deadline, the worker spec and the outputs sweep.
 */
export const REMOTE_RUNNERS = ["batch", "cloudrun", "cloudrun-gpu"] as const;
export type RemoteRunner = (typeof REMOTE_RUNNERS)[number];
export const isRemoteRunner = (name: string): name is RemoteRunner =>
  (REMOTE_RUNNERS as readonly string[]).includes(name);

/**
 * How long any link the worker is given lives (V4): 15 minutes, its read links (`start`, `input`)
 * and its upload links (`outputs`) alike. No single long-lived URL: an open transfer is not cut
 * when its URL expires, and a step that outlasts its links asks again (`input` for the reads,
 * `outputs` for the uploads); a retried attempt asks `start` again.
 */
export const WORKER_URL_TTL_S = 15 * 60;
/** The GPU job's one signed GET URL (ADR 0073 addendum): the worker's 15 minutes. */
export const GPU_INPUT_URL_TTL_S = WORKER_URL_TTL_S;

/** Batch (and Cloud Run) stop an attempt after about 3x the video's length (at least 15 minutes). */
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
