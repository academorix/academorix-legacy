import { VIDEO_FAKE_RESULT_V1 } from "@academorix/domain";
import { APIError } from "encore.dev/api";

import { VIDEO_ALLOWANCE_MISSING, videoAllowanceRegistered } from "./allowance";
import { BATCH_UNAVAILABLE, batchRuntime } from "./batch-config";
import { BatchRunner } from "./batch-runner";

export { BatchRunner };

/*
 * The video job runner seam (ADR 0041 rule 1): GPU work runs outside Encore. The service hands a
 * job spec to a runner and later loads a `VideoResultV1` (validated against the shared schema in
 * `ingest.ts`, the same path as `POST /internal/video/jobs/:id/result`).
 *
 * - `LocalFakeRunner` is the only runner that runs: it answers at once with the shared fixture
 *   result (`packages/academorix/domain/src/video/fixtures/result-v1.json`, the Python worker's
 *   fake pipeline output), so the whole path — upload, job, identities, approval, development,
 *   credits — is exercised end to end without a GPU, a provider or a frame.
 * - `BatchRunner` (batch-runner.ts, ADR 0045): AWS Batch on GPU instances in the GPU stack's
 *   region (`infra/video-analysis`). It submits the job; the worker calls back (signed) for its
 *   presigned URLs and with its outcome, and a cron polls Batch as the fallback. Available only when
 *   the environment has its GPU stack, `VideoWorkerCallbackSecret` and an AWS runtime identity
 *   (batch-config.ts) AND a Video Analytics allowance is registered (allowance.ts, fail closed);
 *   otherwise "batch" is refused before a job is created.
 *
 * `video.analysis.runner` (a global text flag, "fake" everywhere) picks the runner. Switching an
 * environment to "batch" is an operator step (docs/runbooks/video-worker.md).
 */

export const RUNNER_NOT_CONFIGURED = "not configured until the video DPIA is signed";
export const RUNNER_FLAG = "video.analysis.runner";

/** What a runner is given: never an athlete id, a name or a URL — the object key is private. */
export interface VideoJobSpec {
  jobId: string;
  objectKey: string;
  durationS: number | null;
  analysisFps: number;
  pitch: { lengthM: number; widthM: number };
  detector: "fake";
  /** The batch runner only: the job's academy (signs the worker's calls; never sent to it). */
  tenantId?: string;
}

export type RunOutcome =
  /** The result is here now (the local fake). */
  | { kind: "done"; result: unknown }
  /** Submitted; the result comes back through the internal result endpoint. */
  | { kind: "submitted"; externalId: string };

export interface VideoJobRunner {
  readonly name: "fake" | "batch";
  run(spec: VideoJobSpec): Promise<RunOutcome>;
}

export class LocalFakeRunner implements VideoJobRunner {
  readonly name = "fake" as const;
  run(_spec: VideoJobSpec): Promise<RunOutcome> {
    // A deep copy: ingest never shares (or mutates) the module's fixture.
    return Promise.resolve({
      kind: "done",
      result: JSON.parse(JSON.stringify(VIDEO_FAKE_RESULT_V1)) as unknown,
    });
  }
}

/**
 * The runner for the flag's value: "fake", or "batch" where the environment has everything the
 * batch runner needs (else refused). Anything else is refused. Either way no job is created.
 */
export function runnerFor(value: string): VideoJobRunner {
  const v = value.trim();
  if (v === "fake") return new LocalFakeRunner();
  if (v === "batch") {
    const rt = batchRuntime();
    if (!rt) throw APIError.failedPrecondition(BATCH_UNAVAILABLE);
    // GPU time costs money: no allowance wired, no batch (allowance.ts, fail closed).
    if (!videoAllowanceRegistered()) throw APIError.failedPrecondition(VIDEO_ALLOWANCE_MISSING);
    return new BatchRunner(rt);
  }
  throw APIError.failedPrecondition(
    `Video analysis runner "${v.slice(0, 20)}" is not a runner: "fake" or "batch"`,
  );
}
