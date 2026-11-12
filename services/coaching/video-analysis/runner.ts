import { VIDEO_FAKE_RESULT_V1 } from "@academorix/domain";
import { APIError } from "encore.dev/api";

/*
 * The video job runner seam (ADR 0041 rule 1): GPU work runs outside Encore. The service hands a
 * job spec to a runner and later loads a `VideoResultV1` (validated against the shared schema in
 * `ingest.ts`, the same path as `POST /internal/video/jobs/:id/result`).
 *
 * - `LocalFakeRunner` is the only runner that runs: it answers at once with the shared fixture
 *   result (`packages/academorix/domain/src/video/fixtures/result-v1.json`, the Python worker's
 *   fake pipeline output), so the whole path — upload, job, identities, approval, development,
 *   credits — is exercised end to end without a GPU, a provider or a frame.
 * - `BatchRunner` is the seam for AWS Batch on g6 GPUs in me-central-1 (the worker container in
 *   ECR, credentials through `readAppSecret`). It refuses: not configured until the video DPIA is
 *   signed.
 *
 * `video.analysis.runner` (a global text flag, "fake" everywhere) picks the runner, and only
 * "fake" is accepted: any other value is refused before a job is created.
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

export class BatchRunner implements VideoJobRunner {
  readonly name = "batch" as const;
  run(_spec: VideoJobSpec): Promise<RunOutcome> {
    return Promise.reject(
      APIError.failedPrecondition(`Video analysis runner ${RUNNER_NOT_CONFIGURED}`),
    );
  }
}

/**
 * The runner for the flag's value. Only "fake" is accepted; "batch" names the stub (which
 * refuses), anything else is refused here. Either way no job is created.
 */
export function runnerFor(value: string): VideoJobRunner {
  const v = value.trim();
  if (v === "fake") return new LocalFakeRunner();
  if (v === "batch")
    throw APIError.failedPrecondition(`Video analysis runner "batch" is ${RUNNER_NOT_CONFIGURED}`);
  throw APIError.failedPrecondition(
    `Video analysis runner "${v.slice(0, 20)}" is not a runner: only "fake" runs before the video DPIA is signed`,
  );
}
