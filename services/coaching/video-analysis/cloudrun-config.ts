// Academorix file contract:
// Purpose: the Doha CPU job's configuration per environment — which Cloud Run job in me-central1, the callback secret its keys derive from, where the worker calls back — and the one switch that says the "cloudrun" runner can run here.
// Boundary: names only, never a value; the job map stays empty until infrastructure creates the job; no key file (the service's runtime identity); validated to me-central1 at load.
// Runtime: encore service (video-analysis)
// Governing contract: docs/adr/0073-video-analysis-cpu-doha.md

import { appMeta } from "encore.dev";

import { envConfig } from "../../lib/env-config";
import { readCallbackSecret, WORKER_CALLBACK_PATH } from "./batch-config";
import {
  checkCloudRunTargets,
  metadataToken,
  RestCloudRunClient,
  type CloudRunClient,
  type CloudRunTarget,
} from "./cloudrun-client";

/*
 * The Doha CPU job (ADR 0073): one Cloud Run job per Encore environment NAME, in GCP me-central1.
 *
 * - The map is EMPTY on purpose until infrastructure creates the job (Artifact Registry repository,
 *   the job from `workers/video-analysis/Dockerfile.cpu`, its own service account, and
 *   `run.jobs.runWithOverrides` + execution read / cancel for this service's account on that job
 *   only; docs/runbooks/video-worker.md). Nothing is applied in this phase.
 * - It is validated when this module loads: an entry outside me-central1, or with a malformed
 *   project id or job name, throws, so the service never starts with video pointed elsewhere.
 * - No key: the service calls Cloud Run as its own runtime service account (metadata server), so
 *   only a GCP environment can have the runner. Local, test, Encore Cloud and AWS answer null.
 * - The worker's per-job keys derive from `VideoWorkerCallbackSecret` (batch-config.ts), the same
 *   secret and the same signed protocol as the GPU job; no new secret.
 *
 * `cloudRunRuntime()` null means the "cloudrun" runner is refused (runner.ts), whatever the flag
 * and the privacy switch say; the fake stays in use.
 */
export const VIDEO_CLOUD_RUN_JOB_BY_ENV_NAME: Readonly<Record<string, CloudRunTarget>> =
  checkCloudRunTargets({});

/** The Doha job for an Encore environment name; null = none yet. Exact names only. */
export function cloudRunTargetFor(
  encoreEnvName: string,
  jobs: Readonly<Record<string, CloudRunTarget>> = VIDEO_CLOUD_RUN_JOB_BY_ENV_NAME,
): CloudRunTarget | null {
  const map = checkCloudRunTargets(jobs);
  return Object.hasOwn(map, encoreEnvName) ? (map[encoreEnvName] ?? null) : null;
}

export interface CloudRunRuntime {
  client: CloudRunClient;
  target: CloudRunTarget;
  /** The callback secret (each job's enrol and attempt keys derive from it). */
  secret: string;
  /** Where the worker calls back: this environment's public API origin + the worker route. */
  callbackUrl: string;
}

let override: CloudRunRuntime | null | undefined;
let cached: { client: RestCloudRunClient; key: string } | null = null;

/** Tests only: the Cloud Run runtime to use (a fake client and a test secret), or null for none. */
export function setCloudRunRuntimeForTests(r: CloudRunRuntime | null | undefined): void {
  if (appMeta().environment.type !== "test")
    throw new Error("setCloudRunRuntimeForTests is for tests only");
  override = r;
}

/** The Cloud Run runtime, or null when anything it needs is missing (the runner then refuses). */
export function cloudRunRuntime(): CloudRunRuntime | null {
  if (override !== undefined) return override;
  const env = appMeta().environment;
  if (env.cloud !== "gcp") return null;
  const target = cloudRunTargetFor(env.name);
  const secret = readCallbackSecret();
  if (!target || !secret) return null;
  const key = JSON.stringify(target);
  if (!cached || cached.key !== key)
    cached = { key, client: new RestCloudRunClient(target, metadataToken()) };
  return {
    client: cached.client,
    target,
    secret,
    callbackUrl: `${envConfig().apiBaseUrl}${WORKER_CALLBACK_PATH}`,
  };
}
