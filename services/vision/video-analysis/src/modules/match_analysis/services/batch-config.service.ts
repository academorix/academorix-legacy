import { appMeta } from "encore.dev";

import { runningSelfHosted } from "#lib/aws-runtime-credentials";
import { envConfig, selectEnvName, type EnvName } from "#lib/env-config";
import { readAppSecret } from "#lib/secrets";
import {
  runtimeCredentials,
  SigV4BatchClient,
  type BatchClient,
  type BatchTarget,
} from "../functions/batch-client.function";
import { GPU_REGIONS } from "../../cloudrun/functions/cloudrun-client.function";
import { videoWorkerCallbackSecret as callbackSecret } from "../../../infra/secrets";

/*
 * The batch runner's configuration (ADR 0045).
 *
 * Secret (name only; the owner keeps the value in Infisical `/services/backend`, one per
 * environment, synced to Encore by `packages/academorix/cli/src/core/scripts/secrets/sync-to-encore.sh`):
 *
 *   VideoWorkerCallbackSecret   32 random bytes, base64 (`openssl rand -base64 32`). Per-job worker
 *                               keys are derived from it (worker-auth.ts). Empty = the "batch"
 *                               runner is unavailable (fail closed).
 *
 * Not secret, per environment, in code: the superseded AWS stack's region, queue, job definition and
 * submit role name. They match `infra/video-analysis` (stack `AcademorixVideoWorker-<env>`, never
 * deployed), which names these resources deterministically. AWS credentials are never configured:
 * the service assumes the submit role from its own runtime role (batch-client.ts). "batch" is
 * refused at selection (runner-choice.ts `BATCH_REFUSED`); this target only lets a row from before
 * the ruling be terminated by the poll or a match's deletion. Video is processed on the Cloud Run
 * jobs (ADR 0073): the Doha CPU job in me-central1 and the GPU job in `VIDEO_GPU_REGION`.
 */

/**
 * The GPU region: the GPU Cloud Run job (ADR 0073 addendum, owner decision 27 Nov 2026) runs in the
 * EU, europe-west4, and stores nothing there. The same value as `gpu_region` in
 * infra/gcp-vision (variables.tf allows only it; both tfvars set it) and `GPU_REGIONS.eu`
 * (cloudrun-client.ts); batch-client.test.ts ties all three, so they cannot drift.
 */
export const VIDEO_GPU_REGION = GPU_REGIONS.eu;

/**
 * The AWS region of the superseded, refused AWS Batch seam (ADR 0045, never deployed): only so a
 * Batch row from before the ruling can still be terminated. Not where any video is processed, and
 * never used on a self-host ({@link batchTargetFor} refuses there, ACA-3982 wave r6).
 */
export const SUPERSEDED_BATCH_REGION = "me-central-1";

/**
 * What a GPU hour costs us, in micro-US$ (the Ops view's estimate: GPU seconds x this). Still the
 * figure read for the superseded AWS GPU (g6.xlarge on demand in AWS me-central-1 with its 100 GB
 * disk and public address, AWS CLI, KS account, 17 Nov 2026, the owner's one-pager, part b):
 * US$1.0065 an hour. An estimate, not a bill: replace it with the L4 Cloud Run price in
 * `VIDEO_GPU_REGION` once it is read (no cloud call is made from here).
 */
export const VIDEO_GPU_MICROS_PER_HOUR = 1_006_500;

/** The app-side monthly GPU spend cap, US$150 (read by the operator runs API). No platform budgets-stack budget backs it: the AWS GPU stack never deployed. */
export const VIDEO_GPU_MONTHLY_BUDGET_MICROS = 150_000_000;

/**
 * The superseded Batch target of an environment, or null. ACA-3982 wave r6: null on a self-host
 * (`selfHosted`, the marker or an exact self-hosted name, `runningSelfHosted`): its region is the
 * hard-coded {@link SUPERSEDED_BATCH_REGION}, never the cell's active region, so a self-host never
 * signs a call there (fail closed; the "batch" runner is refused at selection anyway).
 */
export const batchTargetFor = (env: EnvName, selfHosted = false): BatchTarget | null =>
  !selfHosted && (env === "staging" || env === "production")
    ? {
        region: SUPERSEDED_BATCH_REGION,
        jobQueue: `academorix-video-${env}`,
        jobDefinition: `academorix-video-worker-${env}`,
        submitRoleName: `academorix-video-submit-${env}`,
      }
    : null;

export const BATCH_UNAVAILABLE =
  "The batch video runner isn't set up in this environment (GPU stack, callback secret or AWS identity missing)";

export interface BatchRuntime {
  client: BatchClient;
  target: BatchTarget;
  /** The callback secret (each job's enrol and attempt keys derive from it). */
  secret: string;
  /** Where the worker calls back: this environment's public API origin + the worker route. */
  callbackUrl: string;
}

let override: BatchRuntime | null | undefined;
let cached: { client: SigV4BatchClient; key: string } | null = null;

/** Tests only: the batch runtime to use (a fake client and a test secret), or null for none. */
export function setBatchRuntimeForTests(r: BatchRuntime | null | undefined): void {
  if (appMeta().environment.type !== "test")
    throw new Error("setBatchRuntimeForTests is for tests only");
  override = r;
}

export const WORKER_CALLBACK_PATH = "/video/worker/callback";

/** The batch runtime, or null when anything it needs is missing (the runner then refuses). */
export function batchRuntime(): BatchRuntime | null {
  if (override !== undefined) return override;
  const target = batchTargetFor(
    selectEnvName(appMeta().environment),
    runningSelfHosted(
      process.env as Record<string, string | undefined>,
      appMeta().environment.name,
    ),
  );
  const s = readAppSecret(callbackSecret);
  if (!target || !s) return null;
  const key = JSON.stringify(target);
  if (!cached || cached.key !== key)
    cached = {
      key,
      client: new SigV4BatchClient(target, () =>
        // The platform's own workload identity variables (ECS / EKS), not app configuration.
        runtimeCredentials(process.env, fetch, target.region),
      ),
    };
  return {
    client: cached.client,
    target,
    secret: s,
    callbackUrl: `${envConfig().apiBaseUrl}${WORKER_CALLBACK_PATH}`,
  };
}

/** The callback secret alone (the worker endpoint verifies with it even if Batch is unreachable). */
export function workerSecret(): string | null {
  if (override !== undefined) return override?.secret ?? null;
  return readCallbackSecret();
}

/**
 * The callback secret as configured (no test override): the Doha Cloud Run job (cloudrun-config.ts)
 * signs with the same per-job keys, derived from this one secret.
 */
export function readCallbackSecret(): string | null {
  return readAppSecret(callbackSecret) ?? null;
}
