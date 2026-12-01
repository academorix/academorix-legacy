// Academorix file contract:
// Purpose: the Cloud Run Admin API (v2) calls the video service makes for its Cloud Run jobs (the Doha CPU job, and the EU GPU job with its US fallback) — run one execution with per-job overrides, read an execution, cancel it — plus the target check (each job in its one allowed region) and a scripted fake for tests.
// Boundary: no SDK and no key file: the access token comes from the runtime identity (metadata server); every fetch is injectable; errors carry the action, HTTP status and Google's reason code only, never an override value, a token or a URL.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: apps/academorix/help/src/internal/adr/0073-video-analysis-cpu-doha.md

/*
 * The Doha CPU job (ADR 0073): one Cloud Run job per environment in GCP me-central1, built from
 * `workers/academorix/vision-worker/Dockerfile.cpu`. The video service runs it once per analysis with
 * overrides (`jobs.run`): task count 1, the attempt timeout, and four environment values — the job
 * id, the academy's public id, the callback URL and the job's enrol token (worker-auth.ts). Nothing
 * else: no key that can read video, no athlete, no name, no URL to the video. The overrides are
 * visible to anyone who can read the execution, which is why the enrol token signs `start` only
 * and is accepted once per attempt (batch-runner.ts).
 *
 * Three calls on the one job of this environment, as the service's own runtime service account
 * (which infrastructure grants `run.jobs.runWithOverrides` on that job, and read / cancel on its
 * executions; nothing else):
 *
 *   run      POST https://run.googleapis.com/v2/{job}:run              -> the execution's name
 *   get      GET  https://run.googleapis.com/v2/{execution}            -> state, retries, reason
 *   cancel   POST https://run.googleapis.com/v2/{execution}:cancel
 *
 * An execution name is accepted only under this environment's job in that job's region (the project
 * segment may be the configured project id or the configured project NUMBER, nothing else), so a
 * stored external id can never steer a call to another job, project or region.
 *
 * The same client serves the GPU jobs (ADR 0073 addendum, owner decision 27 Nov 2026): the EU job in
 * europe-west4 and the declared US fallback in us-central1. Each client is built for one target and
 * one allowed region; the default allowed region is me-central1, so nothing points outside Doha
 * unless the GPU configuration (cloudrun-config.ts) asks for exactly one of the two GPU regions.
 */

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** The CPU job's region: stored footage stays in Doha (ADR 0073). */
export const CLOUD_RUN_REGION = "me-central1";

/**
 * The GPU jobs' regions (ADR 0073 addendum): processing in the EU (the Netherlands), and the declared
 * US fallback, off unless `video.gpu.usFallback` is on. Nothing is stored in either.
 */
export const GPU_REGIONS = { eu: "europe-west4", us: "us-central1" } as const;
export type GpuPlace = keyof typeof GPU_REGIONS;

/** Every region a Cloud Run video job may be in: Doha (CPU), the EU and the US fallback (GPU). */
export const CLOUD_RUN_REGIONS: readonly string[] = [
  CLOUD_RUN_REGION,
  GPU_REGIONS.eu,
  GPU_REGIONS.us,
];
export const CLOUD_RUN_API = "https://run.googleapis.com/v2";

/** Where this environment's job is. */
export interface CloudRunTarget {
  /** The GCP project id. */
  project: string;
  /**
   * The GCP project number (a public id). Cloud Run may name executions by number; only this one
   * number is accepted besides the project id (isExecutionOf).
   */
  projectNumber: string;
  /** me-central1 for the CPU job; europe-west4 or us-central1 for a GPU job. */
  region: string;
  /** The Cloud Run job's name (`academorix-video-worker-<env>`). */
  job: string;
}

const PROJECT_ID = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const JOB_NAME = /^[a-z](?:[-a-z0-9]{0,61}[a-z0-9])?$/;
const PROJECT_NUMBER = /^\d{6,20}$/;

/**
 * Validate a map of environment name -> target, every target in `region` (me-central1 unless the
 * caller is the GPU configuration, which passes exactly one GPU region). Any other region, or a
 * name that is not a project id / project number / job name, throws: the service would rather not
 * start than run video elsewhere.
 */
export function checkCloudRunTargets(
  map: Readonly<Record<string, CloudRunTarget>>,
  region: string = CLOUD_RUN_REGION,
): Readonly<Record<string, CloudRunTarget>> {
  if (!CLOUD_RUN_REGIONS.includes(region))
    throw new Error(`video Cloud Run jobs may not be in ${region.slice(0, 30)}`);
  for (const [env, t] of Object.entries(map)) {
    if (t.region !== region) throw new Error(`video Cloud Run job for ${env} must be in ${region}`);
    if (!PROJECT_ID.test(t.project))
      throw new Error(`video Cloud Run job for ${env}: not a project id`);
    if (!PROJECT_NUMBER.test(t.projectNumber ?? ""))
      throw new Error(`video Cloud Run job for ${env}: not a project number`);
    if (!JOB_NAME.test(t.job)) throw new Error(`video Cloud Run job for ${env}: not a job name`);
  }
  return map;
}

export const jobPath = (t: CloudRunTarget) =>
  `projects/${t.project}/locations/${t.region}/jobs/${t.job}`;

/**
 * True when `name` is an execution of this target's job: the project segment is the configured
 * project id or the configured project number (no other number), in the target's region.
 */
export function isExecutionOf(t: CloudRunTarget, name: string): boolean {
  const m =
    /^projects\/([a-z0-9-]{1,30})\/locations\/([a-z0-9-]+)\/jobs\/([a-z0-9-]{1,63})\/executions\/([a-z0-9-]{1,63})$/.exec(
      name,
    );
  if (!m) return false;
  const [, project, region, job] = m;
  const ownNumber = PROJECT_NUMBER.test(t.projectNumber ?? "") && project === t.projectNumber;
  return (
    (project === t.project || ownNumber) &&
    CLOUD_RUN_REGIONS.includes(t.region) &&
    region === t.region &&
    job === t.job
  );
}

/** The region an execution name is in (null when it is not an execution name). */
export function executionRegion(name: string | null | undefined): string | null {
  const m = /^projects\/[a-z0-9-]{1,30}\/locations\/([a-z0-9-]+)\/jobs\//.exec(name ?? "");
  return m?.[1] ?? null;
}

/** Cloud Run refusals that mean "no capacity here now", the only ones the US fallback answers. */
export function isCapacityRefusal(e: unknown): boolean {
  if (!(e instanceof CloudRunError)) return false;
  return (
    e.status === 429 ||
    e.status === 503 ||
    e.reason === "RESOURCE_EXHAUSTED" ||
    e.reason === "UNAVAILABLE"
  );
}

/**
 * Run on `primary`; only when it refuses for capacity and a `fallback` is given (the US GPU job
 * while `video.gpu.usFallback` is on), run on the fallback. Any other error is thrown as is (a
 * permission or configuration error must reach the operator, never be hidden by another region).
 */
export async function withCapacityFallback<T, R>(
  primary: T,
  fallback: T | null,
  run: (target: T) => Promise<R>,
  onFallback: () => void = () => undefined,
): Promise<R> {
  try {
    return await run(primary);
  } catch (e) {
    if (!fallback || !isCapacityRefusal(e)) throw e;
    onFallback();
    return run(fallback);
  }
}

export interface RunJobInput {
  /** The container's environment for this execution only. */
  env: { name: string; value: string }[];
  /** Seconds before Cloud Run stops a task attempt (about 3x the video's length). */
  timeoutSeconds: number;
}

/** What the service needs from an execution, mapped from Cloud Run's counters. */
export type ExecutionState = "pending" | "running" | "succeeded" | "failed" | "cancelled";

export interface CloudRunExecutionView {
  name: string;
  state: ExecutionState;
  /** Task attempts that ended and were retried; the attempt running now is this + 1. */
  retried: number;
  /** Cloud Run's reason code for a finished execution (an enum word, never a message). */
  reason?: string;
}

export interface CloudRunClient {
  runJob(input: RunJobInput): Promise<{ execution: string }>;
  /** Null when the execution no longer exists. */
  getExecution(name: string): Promise<CloudRunExecutionView | null>;
  cancelExecution(name: string): Promise<void>;
}

export class CloudRunError extends Error {
  constructor(
    readonly action: string,
    readonly status: number,
    readonly reason: string,
  ) {
    super(`cloud run ${action} failed: ${status} ${reason}`);
    this.name = "CloudRunError";
  }
}

interface ExecutionJson {
  name?: unknown;
  runningCount?: unknown;
  succeededCount?: unknown;
  failedCount?: unknown;
  cancelledCount?: unknown;
  retriedCount?: unknown;
  completionTime?: unknown;
  conditions?: { type?: unknown; reason?: unknown; executionReason?: unknown }[];
}

const count = (v: unknown) => (typeof v === "number" && v > 0 ? Math.floor(v) : 0);
const WORD = /^[A-Z][A-Z0-9_]{0,63}$/;

/** Cloud Run's counters -> one state (task count is always 1). */
export function executionView(e: ExecutionJson): CloudRunExecutionView {
  const done = typeof e.completionTime === "string" && e.completionTime.length > 0;
  const completed = (e.conditions ?? []).find((c) => c?.type === "Completed");
  const raw = completed?.executionReason ?? completed?.reason;
  const reason = typeof raw === "string" && WORD.test(raw) ? raw : undefined;
  const state: ExecutionState =
    count(e.cancelledCount) > 0
      ? "cancelled"
      : done && count(e.succeededCount) >= 1
        ? "succeeded"
        : done
          ? "failed"
          : count(e.runningCount) > 0
            ? "running"
            : "pending";
  return {
    name: typeof e.name === "string" ? e.name : "",
    state,
    retried: count(e.retriedCount),
    ...(reason ? { reason } : {}),
  };
}

/** Our failure code for a finished execution that did not succeed. */
export function failureCode(v: CloudRunExecutionView): "cancelled" | "timeout" | "worker_failed" {
  if (v.state === "cancelled") return "cancelled";
  if (v.reason && /TIMEOUT|DEADLINE/.test(v.reason)) return "timeout";
  return "worker_failed";
}

const reasonOf = async (res: Response, fallback: string) => {
  try {
    const j = (await res.json()) as { error?: { status?: unknown } };
    const s = j.error?.status;
    return typeof s === "string" && WORD.test(s) ? s : fallback;
  } catch {
    return fallback;
  }
};

/** An OAuth access token for the runtime identity (the metadata server on Cloud Run). */
export type TokenSource = () => Promise<string>;

const METADATA_TOKEN =
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";

/** The service's own token from the metadata server, kept until a minute before it expires. */
export function metadataToken(
  fetchImpl: FetchLike = fetch,
  nowMs: () => number = Date.now,
): TokenSource {
  let token: { value: string; until: number } | null = null;
  return async () => {
    if (token && nowMs() < token.until) return token.value;
    const res = await fetchImpl(METADATA_TOKEN, { headers: { "Metadata-Flavor": "Google" } });
    if (!res.ok) throw new CloudRunError("metadata_token", res.status, "METADATA_UNAVAILABLE");
    const j = (await res.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof j.access_token !== "string" || !j.access_token)
      throw new CloudRunError("metadata_token", 502, "METADATA_TOKEN_MISSING");
    const ttl = typeof j.expires_in === "number" && j.expires_in > 0 ? j.expires_in : 300;
    token = { value: j.access_token, until: nowMs() + Math.max(0, ttl - 60) * 1000 };
    return token.value;
  };
}

/** The Cloud Run Admin API v2 over `fetch`, for one job. */
export class RestCloudRunClient implements CloudRunClient {
  /**
   * `region` is the one region this client may call: me-central1 (the CPU job) unless the GPU
   * configuration passes its job's region (cloudrun-config.ts), checked against the target.
   */
  constructor(
    private readonly target: CloudRunTarget,
    private readonly token: TokenSource,
    private readonly fetchImpl: FetchLike = fetch,
    region: string = CLOUD_RUN_REGION,
  ) {
    checkCloudRunTargets({ target }, region);
  }

  private async call(action: string, method: "GET" | "POST", path: string, body?: unknown) {
    const res = await this.fetchImpl(`${CLOUD_RUN_API}/${path}`, {
      method,
      headers: {
        authorization: `Bearer ${await this.token()}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return res;
  }

  async runJob(input: RunJobInput): Promise<{ execution: string }> {
    const timeout = Math.max(60, Math.min(604_800, Math.floor(input.timeoutSeconds)));
    const res = await this.call("run", "POST", `${jobPath(this.target)}:run`, {
      overrides: {
        containerOverrides: [{ env: input.env }],
        taskCount: 1,
        timeout: `${timeout}s`,
      },
    });
    if (!res.ok) throw new CloudRunError("run", res.status, await reasonOf(res, "RUN_FAILED"));
    // The long-running operation's metadata is the new execution.
    const op = (await res.json()) as { metadata?: { name?: unknown } };
    const name = op.metadata?.name;
    if (typeof name !== "string" || !isExecutionOf(this.target, name))
      throw new CloudRunError("run", 502, "NO_EXECUTION_NAME");
    return { execution: name };
  }

  async getExecution(name: string): Promise<CloudRunExecutionView | null> {
    if (!isExecutionOf(this.target, name)) throw new CloudRunError("get", 400, "NOT_THIS_JOB");
    const res = await this.call("get", "GET", name);
    if (res.status === 404) return null;
    if (!res.ok) throw new CloudRunError("get", res.status, await reasonOf(res, "GET_FAILED"));
    return executionView((await res.json()) as ExecutionJson);
  }

  async cancelExecution(name: string): Promise<void> {
    if (!isExecutionOf(this.target, name)) throw new CloudRunError("cancel", 400, "NOT_THIS_JOB");
    const res = await this.call("cancel", "POST", `${name}:cancel`, {});
    // Already gone or already finished: nothing left to stop.
    if (res.status === 404 || res.status === 409) return;
    if (!res.ok)
      throw new CloudRunError("cancel", res.status, await reasonOf(res, "CANCEL_FAILED"));
  }
}

/** The target the fake client (and the tests) use. */
export const FAKE_CLOUD_RUN_TARGET: CloudRunTarget = {
  project: "academorix-test",
  projectNumber: "100000000001",
  region: CLOUD_RUN_REGION,
  job: "academorix-video-worker-test",
};

/** The EU GPU job the tests use (ADR 0073 addendum). */
export const FAKE_GPU_EU_TARGET: CloudRunTarget = {
  project: "academorix-test",
  projectNumber: "100000000001",
  region: GPU_REGIONS.eu,
  job: "academorix-vision-gpu",
};

/** The US fallback GPU job the tests use. */
export const FAKE_GPU_US_TARGET: CloudRunTarget = { ...FAKE_GPU_EU_TARGET, region: GPU_REGIONS.us };

/** A Cloud Run client for tests: records runs and answers scripted executions. */
export class FakeCloudRunClient implements CloudRunClient {
  readonly runs: RunJobInput[] = [];
  readonly cancelled: string[] = [];
  readonly executions = new Map<string, CloudRunExecutionView>();
  failRun = false;
  private n = 0;

  constructor(readonly target: CloudRunTarget = FAKE_CLOUD_RUN_TARGET) {}

  runJob(input: RunJobInput): Promise<{ execution: string }> {
    if (this.failRun) return Promise.reject(new CloudRunError("run", 403, "PERMISSION_DENIED"));
    this.runs.push(input);
    const name = `${jobPath(this.target)}/executions/${this.target.job}-${String(++this.n).padStart(5, "0")}`;
    this.executions.set(name, { name, state: "pending", retried: 0 });
    return Promise.resolve({ execution: name });
  }

  getExecution(name: string): Promise<CloudRunExecutionView | null> {
    return Promise.resolve(this.executions.get(name) ?? null);
  }

  cancelExecution(name: string): Promise<void> {
    this.cancelled.push(name);
    const e = this.executions.get(name);
    if (e) this.executions.set(name, { ...e, state: "cancelled", reason: "CANCELLED" });
    return Promise.resolve();
  }

  /** Cloud Run moved the execution on (running, a retried attempt, finished). */
  setState(name: string, state: ExecutionState, retried = 0, reason?: string): void {
    this.executions.set(name, { name, state, retried, ...(reason ? { reason } : {}) });
  }

  /** The run's environment as a map (tests read the job id / token from it). */
  envOf(i: number): Record<string, string> {
    return Object.fromEntries((this.runs[i]?.env ?? []).map((e) => [e.name, e.value]));
  }
}
