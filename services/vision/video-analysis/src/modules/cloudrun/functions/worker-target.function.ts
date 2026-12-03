// Academorix file contract:
// Purpose: where video analysis work may be dispatched (ACA-3996, CTO ruling 3 Dec 2026): nowhere until the Milan video lane lands. No Doha or Google Cloud target is ever used, configured or not; a request that would need a remote worker queues as "waiting for processing capacity" instead.
// Boundary: pure functions over the configured target; no Encore, no database, no network; it never names an endpoint itself.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: ACA-3996; apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md (superseded for dispatch by ACA-3996)

/*
 * The video worker target (`videoAnalysisWorker`), fail closed:
 *
 * - Production runs in Milan, and video analysis runs where the data is stored. Until the Milan
 *   video lane lands its worker, there is NO target: `VIDEO_WORKER_TARGET` is null, and nothing is
 *   dispatched anywhere.
 * - The Cloud Run jobs (the CPU job in me-central1, the GPU jobs in europe-west4 / us-central1) are
 *   Google Cloud: they are retired as dispatch targets. `cloudRunDispatchTarget` answers null for
 *   every Cloud Run target, a stale Doha or GCP value left in a config map included, so the Cloud
 *   Run client is never built and no job, frame, clip or URL is sent there.
 * - An unknown or unset target never falls back to a default endpoint: `videoWorkerTarget` accepts
 *   only an explicit Milan target whose endpoint names no retired place.
 * - A request whose runner would need the remote worker (its gates otherwise passed) is not an
 *   error: its job row is queued with the runner `WAITING_RUNNER` and the match reads
 *   `waitingForCapacity: true` ("Waiting for processing capacity"; never a fake ETA). A waiting row
 *   is not a remote runner: the worker protocol, the poll and the open-job cap never see it.
 */

/** The places a video worker may run. Only Milan, and only once its lane lands. */
export type VideoWorkerPlace = "milan";

/** An explicit video worker target (filled by the Milan video lane; none until then). */
export interface VideoWorkerTarget {
  place: VideoWorkerPlace;
  /** The worker's endpoint, set explicitly by the Milan lane; never a default. */
  endpoint: string;
}

/** The configured target: none until the Milan video lane lands (ACA-3996). */
export const VIDEO_WORKER_TARGET: VideoWorkerTarget | null = null;

/** The runner a job row carries while it waits for a worker target (no machine, no dispatch). */
export const WAITING_RUNNER = "waiting";

/** The honest status of a queued request with no worker target (a code, never shown raw). */
export const WAITING_FOR_CAPACITY = "waiting_for_capacity";

/**
 * Retired places for video work: Doha and every Google Cloud region family or host. A value that
 * matches is never a dispatch target, whatever config holds it (case-insensitive).
 */
const RETIRED_VIDEO_PLACE =
  /doha|qatar|googleapis\.com|run\.app|(^|[^a-z])(me|europe|us|asia|australia|northamerica|southamerica|africa)-(central|west|east|north|south|northeast|southeast|southwest|northwest)\d+([^a-z0-9]|$)|(^|[^a-z])gcp([^a-z]|$)/i;

/** Whether a target value (a region, host, URL or project id) names a retired place. */
export function isRetiredVideoPlace(value: string | null | undefined): boolean {
  return RETIRED_VIDEO_PLACE.test(String(value ?? ""));
}

/**
 * The target video work may be dispatched to, or null (then nothing is dispatched and requests
 * wait). Only an explicit Milan target with an endpoint that names no retired place; anything
 * else, an unset value included, is null. Never a default.
 */
export function videoWorkerTarget(
  configured: VideoWorkerTarget | null | undefined = VIDEO_WORKER_TARGET,
): VideoWorkerTarget | null {
  if (!configured || configured.place !== "milan") return null;
  const endpoint = typeof configured.endpoint === "string" ? configured.endpoint.trim() : "";
  if (!endpoint.startsWith("https://") || isRetiredVideoPlace(endpoint)) return null;
  return configured;
}

/** The fields of a Cloud Run job this gate reads (a project, a region and a job name). */
export interface CloudRunTargetLike {
  project: string;
  region: string;
  job: string;
}

/**
 * The Cloud Run target video work may be dispatched to: always null (ACA-3996). Cloud Run is
 * Google Cloud, and no job, frame, clip or URL goes to Doha or GCP, so a configured entry (a stale
 * Doha or GCP value) is ignored and the runtime is never built from it.
 */
export function cloudRunDispatchTarget(
  _configured: CloudRunTargetLike | null | undefined,
): CloudRunTargetLike | null {
  return null;
}

/**
 * Whether a request waits for processing capacity: its runner is a remote one (`remote`), the
 * gates that would otherwise refuse it all passed (`gatesPassed`: the signed assessments, the
 * allowance), and there is no runtime to dispatch to (`dispatchReady` false). A request that is
 * refused for a gate is still refused; one that could run, runs.
 */
export function waitsForCapacity(input: {
  remote: boolean;
  gatesPassed: boolean;
  dispatchReady: boolean;
}): boolean {
  return input.remote && input.gatesPassed && !input.dispatchReady;
}

/** Whether a stored job is waiting for a worker target (its runner says so). */
export const isWaitingRunner = (runner: string | null | undefined): boolean =>
  (runner ?? "").trim() === WAITING_RUNNER;
