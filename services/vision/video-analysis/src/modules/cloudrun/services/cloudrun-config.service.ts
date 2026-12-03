// Academorix file contract:
// Purpose: the Cloud Run jobs' configuration per environment, RETIRED as dispatch targets by ACA-3996 (every runtime is null outside tests, so nothing is sent to Doha or GCP) — the Doha CPU job in me-central1 ("cloudrun") and the GPU job in europe-west4 with its US fallback in us-central1 ("cloudrun-gpu", ADR 0073 addendum) — the callback secret their keys derive from, where the worker calls back, and which runtime an execution belongs to.
// Boundary: names only, never a value; the job maps stay empty until infrastructure creates the jobs; no key file (the service's runtime identity); each job validated to its one region at load.
// Runtime: encore service (video-analysis)
// Governing contract: ACA-3996 (dispatch), apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { appMeta } from "encore.dev";

import { VIDEO_GPU_JOBS_BY_ENV_NAME, type VideoGpuJobIds } from "#lib/env-config";
import {
  checkCloudRunTargets,
  CLOUD_RUN_REGION,
  CloudRunError,
  GPU_REGIONS,
  isExecutionOf,
  type CloudRunClient,
  type CloudRunExecutionView,
  type CloudRunTarget,
  type GpuPlace,
} from "../functions/cloudrun-client.function";
import {
  chooseGpuJobs,
  CLOUDRUN,
  CLOUDRUN_GPU,
} from "../../match_analysis/functions/runner-choice.function";
import {
  cloudRunDispatchTarget,
  type CloudRunTargetLike,
} from "../functions/worker-target.function";

/*
 * The Doha CPU job (ADR 0073): one Cloud Run job per Encore environment NAME, in GCP me-central1.
 *
 * - The map is EMPTY on purpose until infrastructure creates the job (Artifact Registry repository,
 *   the job from `workers/vision/video-analysis/Dockerfile.cpu`, its own service account, and
 *   `run.jobs.runWithOverrides` + execution read / cancel for this service's account on that job
 *   only; apps/academorix/docs/src/internal/runbooks/video-worker.md). Nothing is applied in this phase.
 * - It is validated when this module loads: an entry outside me-central1, or with a malformed
 *   project id or job name, throws, so the service never starts with video pointed elsewhere.
 * - No key: the service calls Cloud Run as its own runtime service account (metadata server), so
 *   only a GCP environment can have the runner. Local, test, Encore Cloud and AWS answer null.
 * - The worker's per-job keys derive from `VideoWorkerCallbackSecret` (batch-config.ts), the same
 *   secret and the same signed protocol as the GPU job; no new secret.
 *
 * `cloudRunRuntime()` null means nothing runs on Cloud Run (runner.ts), whatever the flag and the
 * privacy switch say: a match whose gates passed queues as "waiting for processing capacity"
 * (ACA-3996, worker-target.function.ts); every other kind is refused; the fake stays in use.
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

/** Tests only: the Cloud Run runtime to use (a fake client and a test secret), or null for none. */
export function setCloudRunRuntimeForTests(r: CloudRunRuntime | null | undefined): void {
  if (appMeta().environment.type !== "test")
    throw new Error("setCloudRunRuntimeForTests is for tests only");
  override = r;
}

/**
 * The Cloud Run runtime: always null outside tests (ACA-3996, CTO ruling 3 Dec 2026). Cloud Run is
 * Google Cloud, and no video job, frame, clip or URL goes to Doha or GCP: a configured job (a stale
 * Doha value in the map above) is refused by `cloudRunDispatchTarget`, no client is built and
 * nothing is called. A request that would run here queues as "waiting for processing capacity"
 * (worker-target.function.ts) until the Milan video lane lands its own target.
 */
export function cloudRunRuntime(): CloudRunRuntime | null {
  if (override !== undefined) return override;
  return runtimeFrom(cloudRunDispatchTarget(cloudRunTargetFor(appMeta().environment.name)));
}

/**
 * The one place a Cloud Run runtime could be built from a dispatch target, kept closed: no client,
 * no token and no callback URL are made from any target while Cloud Run is retired (ACA-3996), and
 * an unset target never falls back to a default endpoint.
 */
function runtimeFrom(_target: CloudRunTargetLike | null): null {
  return null;
}

/*
 * The GPU jobs (ADR 0073 addendum, owner decision 27 Nov 2026): processing in the EU (europe-west4),
 * the US job (us-central1) only as the declared fallback; storage stays in Doha. The ids are public
 * and come from env-config (`VIDEO_GPU_JOBS_BY_ENV_NAME`, empty until infrastructure creates the
 * jobs); the regions are fixed here. The same callback secret, the same signed protocol and the same
 * CloudRunJobRunner as the CPU job; the client for each job may call its own region only.
 */

/** The GPU job of an environment in one place (eu | us); null = none. Exact names only. */
export function gpuTargetFor(
  encoreEnvName: string,
  place: GpuPlace,
  jobs: Readonly<Record<string, VideoGpuJobIds>> = VIDEO_GPU_JOBS_BY_ENV_NAME,
): CloudRunTarget | null {
  if (!Object.hasOwn(jobs, encoreEnvName)) return null;
  const ids = jobs[encoreEnvName];
  if (!ids) return null;
  const region = GPU_REGIONS[place];
  const target: CloudRunTarget = {
    project: ids.project,
    projectNumber: ids.projectNumber,
    region,
    job: ids.job,
  };
  checkCloudRunTargets({ [encoreEnvName]: target }, region);
  return target;
}

/** Validate every GPU entry for both places at load: a malformed id stops the service. */
export function checkGpuJobs(
  jobs: Readonly<Record<string, VideoGpuJobIds>>,
): Readonly<Record<string, VideoGpuJobIds>> {
  for (const env of Object.keys(jobs))
    for (const p of ["eu", "us"] as const) gpuTargetFor(env, p, jobs);
  return jobs;
}
checkGpuJobs(VIDEO_GPU_JOBS_BY_ENV_NAME);

let gpuOverride: Partial<Record<GpuPlace, CloudRunRuntime | null>> | undefined;

/** Tests only: the GPU runtimes to use per place (a fake client in that place's region), or none. */
export function setGpuRuntimesForTests(
  r: Partial<Record<GpuPlace, CloudRunRuntime | null>> | undefined,
): void {
  if (appMeta().environment.type !== "test")
    throw new Error("setGpuRuntimesForTests is for tests only");
  gpuOverride = r;
}

/**
 * The GPU job's runtime in one place: always null outside tests (ACA-3996). The GPU jobs are Cloud
 * Run (Google Cloud, europe-west4 / us-central1): a configured entry is refused, nothing is called.
 */
export function gpuRuntime(place: GpuPlace): CloudRunRuntime | null {
  if (gpuOverride !== undefined) return gpuOverride[place] ?? null;
  return runtimeFrom(cloudRunDispatchTarget(gpuTargetFor(appMeta().environment.name, place)));
}

/** The runner a runtime serves, from its job's region: Doha is "cloudrun", the GPU regions "cloudrun-gpu". */
export function cloudRunnerOf(rt: Pick<CloudRunRuntime, "target">): "cloudrun" | "cloudrun-gpu" {
  return rt.target.region === CLOUD_RUN_REGION ? CLOUDRUN : CLOUDRUN_GPU;
}

/** Where a Cloud Run choice runs: the job to use and, for the GPU, the US job to fall back to. */
export interface CloudRunSelection {
  primary: CloudRunRuntime | null;
  fallback: CloudRunRuntime | null;
}

/**
 * The runtimes a Cloud Run flag value runs on: "cloudrun" is the Doha CPU job; "cloudrun-gpu" is the
 * EU job, with the US job only when `usFallback` (`video.gpu.usFallback`, read by the server) is on:
 * then the US job is the fallback when the EU refuses for capacity, or the job itself while the EU
 * job isn't wired. Anything else selects nothing.
 */
export function cloudRunSelection(value: string, usFallback = false): CloudRunSelection {
  const v = value.trim();
  if (v === CLOUDRUN) return { primary: cloudRunRuntime(), fallback: null };
  if (v !== CLOUDRUN_GPU) return { primary: null, fallback: null };
  // The US runtime is not even read unless the switch is on.
  return chooseGpuJobs(gpuRuntime("eu"), usFallback ? gpuRuntime("us") : null, usFallback);
}

/**
 * Every Cloud Run runtime this environment has: the CPU job and both GPU jobs, whatever the flags
 * say now (a job started before a flag changed is still polled, checked and cancelled).
 */
export function cloudRunRuntimes(): CloudRunRuntime[] {
  return [cloudRunRuntime(), gpuRuntime("eu"), gpuRuntime("us")].filter(
    (r): r is CloudRunRuntime => r !== null,
  );
}

/** The runtime whose job an execution belongs to; null when none of this environment's. */
export function runtimeForExecution(name: string): CloudRunRuntime | null {
  return cloudRunRuntimes().find((rt) => isExecutionOf(rt.target, name)) ?? null;
}

/**
 * A Cloud Run client over every runtime of this environment, for the calls that start from an
 * execution's name (the start check, a cancel): each name goes to the client of its own job, and a
 * name of no job here is refused (never sent anywhere). Null when the environment has no Cloud Run job.
 */
export function cloudRunExecutions(
  runtimes: readonly CloudRunRuntime[] = cloudRunRuntimes(),
): CloudRunClient | null {
  if (!runtimes.length) return null;
  const owner = (name: string) => runtimes.find((rt) => isExecutionOf(rt.target, name)) ?? null;
  return {
    runJob: () => Promise.reject(new CloudRunError("run", 400, "NO_TARGET")),
    getExecution: (name: string): Promise<CloudRunExecutionView | null> => {
      const rt = owner(name);
      return rt
        ? rt.client.getExecution(name)
        : Promise.reject(new CloudRunError("get", 400, "NOT_THIS_JOB"));
    },
    cancelExecution: (name: string): Promise<void> => {
      const rt = owner(name);
      return rt
        ? rt.client.cancelExecution(name)
        : Promise.reject(new CloudRunError("cancel", 400, "NOT_THIS_JOB"));
    },
  };
}
