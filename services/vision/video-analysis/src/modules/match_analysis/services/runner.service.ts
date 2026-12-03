import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import { VIDEO_FAKE_RESULT_V1 } from "@academorix/domain";
import { appMeta } from "encore.dev";
import { APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { coded } from "#lib/errors";
import { VIDEO_ALLOWANCE_MISSING, videoAllowanceRegistered } from "./allowance.service";
import { BatchRunner } from "./batch-runner.service";
import type { MatchDataJobSpec } from "../../video_analysis/functions/match-data-rules";
import {
  cloudRunSelection,
  type CloudRunRuntime,
} from "../../cloudrun/services/cloudrun-config.service";
import { CloudRunJobRunner } from "../../cloudrun/services/cloudrun-runner.service";
import {
  BATCH_REFUSED,
  choiceWaitsForCapacity,
  cloudRunRefusal,
  isCloudRunRunner,
  trialDayRefusal,
  type RunnerChoice,
} from "../functions/runner-choice.function";

export { BatchRunner, CloudRunJobRunner };

/*
 * The video job runner seam (ADR 0041 rule 1): GPU work runs outside Encore. The service hands a
 * job spec to a runner and later loads a `VideoResultV1` (validated against the shared schema in
 * `pipeline.ts` `ingestResult`, the same path as `POST /internal/video/jobs/:id/result`).
 *
 * - `LocalFakeRunner` (the default everywhere): answers at once with the shared fixture result
 *   (`packages/academorix/domain/src/core/video/fixtures/result-v1.json`, the Python worker's fake
 *   pipeline output), so the whole path — upload, job, identities, approval, development, credits —
 *   runs without a GPU, a provider or a frame.
 * - `LocalWorkerRunner` ("rfdetr", w2): the real worker (`workers/vision/video-analysis`, RF-DETR +
 *   ByteTrack + PaddleOCR, ADR 0042) as a subprocess of a developer machine's venv
 *   (`~/.cache/academorix/video-venv`) with the fine-tuned weights under
 *   `~/.cache/academorix/video-models/` (never in the repo). Local and test environments only: on
 *   any cloud it refuses before a job is created. The staged video, the job spec and the result
 *   live in a private temp directory deleted when the job ends. Nothing leaves the machine.
 * - `BatchRunner` (batch-runner.ts, ADR 0045; superseded by ADR 0073, history: video is processed
 *   on the Cloud Run jobs, never on AWS): AWS Batch on GPU instances. "batch" is REFUSED at
 *   selection, whatever the environment has (`BATCH_REFUSED`, the Doha blur rule of 28 Nov 2026:
 *   no runner outside Doha reads an original). The class, the poll and the cancel path stay only
 *   so a row from before can still settle; such a row's signed start is refused too (it has no
 *   Doha blur, batch-runner.ts `attemptInput`).
 *
 * - `CloudRunJobRunner` ("cloudrun", cloudrun-runner.ts, ADR 0073): the CPU Cloud Run job in GCP
 *   me-central1 (Doha), where children's footage stays. Same signed worker protocol as the batch
 *   runner. A match here; a trial day's analysis, highlight cuts and skills clips run on the same
 *   job as kind jobs (kind-jobs.ts), each chosen by its own flag.
 *   Available only when the server read `video.privacy.assessmentSigned` as on, this environment
 *   has its Cloud Run job, the callback secret and a GCP runtime identity (cloudrun-config.ts),
 *   AND a Video Analytics allowance is registered; otherwise refused before a job is created.
 * - The same `CloudRunJobRunner` as "cloudrun-gpu" (ADR 0073 addendum): the GPU Cloud Run job in
 *   europe-west4 (the EU), the stored video staying in Doha; the US job in us-central1 only while
 *   `video.gpu.usFallback` is on. Refused unless the server read BOTH
 *   `video.privacy.assessmentSigned` and `video.privacy.gpuTransferAssessed` as on, the environment
 *   has its GPU job (env-config `VIDEO_GPU_JOBS_BY_ENV_NAME`) and the allowance is registered.
 *
 * `video.analysis.runner` (a global text flag, "fake" everywhere) picks a match's runner; a trial
 * day has its own flag, `video.trialDay.runner` (fake | cloudrun | cloudrun-gpu; runner-choice.ts).
 * Switching an environment to "batch", "cloudrun" or "cloudrun-gpu" is an operator step
 * (apps/academorix/docs/src/internal/runbooks/video-worker.md).
 */

export const RUNNER_NOT_CONFIGURED = "not configured until the video DPIA is signed";
export const RUNNER_FLAG = "video.analysis.runner";
export const LOCAL_ONLY =
  "runs only on a developer machine with the local video venv and weights (ADR 0042)";

/** The detector weights' register key the worker uses by default (`worker/detectors/weights.py`). */
export const GENERIC_WEIGHTS_KEY = "rfdetr-small-coco";

/** Where the real worker's files are on a developer machine. */
export interface LocalWorkerFiles {
  python: string;
  weights: string;
  /** The weights' register key (class map, thresholds, SHA-256); the generic COCO record when unset. */
  weightsKey?: string;
}

/** The real worker's files on a developer machine (never in the repo, never in an image). */
export const LOCAL_WORKER: LocalWorkerFiles = {
  python: join(homedir(), ".cache/academorix/video-venv/bin/python"),
  /** The generic RF-DETR Small COCO checkpoint (ADR 0073); the worker checks its SHA-256. */
  weights: join(homedir(), ".cache/academorix/video-models/rfdetr-small-coco/rf-detr-small.pth"),
  weightsKey: GENERIC_WEIGHTS_KEY,
};

/** What a runner is given: never an athlete id, a name or a URL — the object key is private. */
export interface VideoJobSpec {
  jobId: string;
  objectKey: string;
  durationS: number | null;
  analysisFps: number;
  pitch: { lengthM: number; widthM: number };
  detector: "fake" | "rf-detr";
  /** The sport's thresholds (`sportVideo(key)`). */
  speeds?: {
    highSpeedMps: number;
    sprintMps: number;
    sprintMinS: number;
    involvementRadiusM: number;
  };
  heatmap?: { cols: number; rows: number };
  /** The venue calibration, landmarks already in metres (only while the calibration flag is on). */
  calibration?: { points: { u: number; v: number; xM: number; yM: number }[] } | null;
  /** Our squad's shirt numbers: numbers only, never who wears them. */
  squadNumbers?: number[];
  ourSide?: "home" | "away";
  /** Sampled positions per track and the ball (only while `video.studioMoment` is on). */
  paths?: { stepMs: number } | null;
  /**
   * Match data (only while `video.analysis.matchData` is on, ACA-2829): the sport's set-piece and
   * pressing rules, its usual number of periods and a coach's period marks. Numbers only.
   */
  matchData?: MatchDataJobSpec | null;
  /**
   * The tracking file (only while `video.analysis.dataPlatform` is on and the runner is remote, ADR
   * 0080): the worker also writes every track's position per frame as `tracking.parquet`.
   */
  trackingStore?: boolean;
  /** The remote runners only (batch, cloudrun): the job's academy (signs the worker's calls). */
  tenantId?: string;
  /** The local runner only: the staged file (set by the runner, deleted when the job ends). */
  videoPath?: string;
}

export type RunOutcome =
  /** The result is here now (the local fake). */
  | { kind: "done"; result: unknown }
  /** Submitted; the result comes back through `hooks.done` or the internal result endpoint. */
  | { kind: "submitted"; externalId: string };

/** How a runner that answers later hands its result back (in-process). */
export interface RunHooks {
  done(result: unknown): Promise<void>;
  failed(code: string): Promise<void>;
}

export interface VideoJobRunner {
  readonly name: "fake" | "rfdetr" | "batch" | "cloudrun" | "cloudrun-gpu";
  /** The runner reads the raw video from a local file (the files service stages it). */
  readonly needsLocalVideo: boolean;
  run(spec: VideoJobSpec, hooks: RunHooks): Promise<RunOutcome>;
}

export class LocalFakeRunner implements VideoJobRunner {
  readonly name = "fake" as const;
  readonly needsLocalVideo = false;
  run(_spec: VideoJobSpec): Promise<RunOutcome> {
    // A deep copy: ingest never shares (or mutates) the module's fixture.
    return Promise.resolve({
      kind: "done",
      result: JSON.parse(JSON.stringify(VIDEO_FAKE_RESULT_V1)) as unknown,
    });
  }
}

/** How long a local run may take before it is stopped (seconds). */
export const localTimeoutS = (durationS: number | null) =>
  Math.min(4 * 3600, Math.max(600, (durationS ?? 7200) * 30));

/** Spawns a process; tests replace it. Never a shell: the argument list is passed as is. */
export type Spawner = (
  cmd: string,
  args: string[],
  opts: { env: Record<string, string>; timeoutS: number },
) => Promise<{ code: number | null }>;

const defaultSpawner: Spawner = (cmd, args, opts) =>
  new Promise((resolve) => {
    const child = spawn(cmd, args, { env: opts.env, stdio: ["ignore", "ignore", "pipe"] });
    let tail = "";
    child.stderr?.on("data", (b: Buffer) => {
      tail = (tail + b.toString("utf8")).slice(-2000);
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), opts.timeoutS * 1000);
    child.on("close", (code) => {
      clearTimeout(timer);
      // The worker never prints a frame, a name or a path of a person; its last line says why.
      if (code !== 0) warn("video: local worker failed", { code, last: tail.split("\n").at(-2) });
      resolve({ code });
    });
    child.on("error", () => {
      clearTimeout(timer);
      resolve({ code: -1 });
    });
  });

export class LocalWorkerRunner implements VideoJobRunner {
  readonly name = "rfdetr" as const;
  readonly needsLocalVideo = true;

  constructor(
    private readonly files: LocalWorkerFiles = LOCAL_WORKER,
    private readonly spawner: Spawner = defaultSpawner,
  ) {}

  async run(spec: VideoJobSpec, hooks: RunHooks): Promise<RunOutcome> {
    if (!spec.videoPath) throw APIError.failedPrecondition("The video was not staged");
    const dir = await mkdtemp(join(tmpdir(), "academorix-video-job-"));
    const job = join(dir, "job.json");
    const out = join(dir, "result.json");
    const report = join(dir, "report.json");
    await writeFile(job, JSON.stringify({ ...spec, detector: "rf-detr" }), { mode: 0o600 });
    // In the background: the request returns now, the match polls until the job settles.
    void (async () => {
      try {
        const { code } = await this.spawner(
          this.files.python,
          ["-I", "-m", "worker.main", "--job", job, "--out", out, "--report", report],
          {
            env: {
              HOME: homedir(),
              PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin",
              ACADEMORIX_RFDETR_WEIGHTS: this.files.weights,
              ACADEMORIX_DETECTOR_WEIGHTS: this.files.weightsKey ?? GENERIC_WEIGHTS_KEY,
              PYTHONDONTWRITEBYTECODE: "1",
            },
            timeoutS: localTimeoutS(spec.durationS),
          },
        );
        if (code !== 0) return await hooks.failed("worker_failed");
        await hooks.done(JSON.parse(await readFile(out, "utf8")) as unknown);
      } catch {
        await hooks.failed("worker_failed").catch(() => undefined);
      } finally {
        await rm(dir, { recursive: true, force: true });
        await rm(spec.videoPath!, { force: true });
      }
    })();
    return { kind: "submitted", externalId: `local-${spec.jobId}` };
  }
}

/**
 * Whether a match's runner choice waits for processing capacity (ACA-3996): a Cloud Run value whose
 * gates passed while this environment can dispatch nowhere (no Cloud Run runtime: Doha and GCP are
 * retired; no Milan worker target yet). Then the upload or retry queues a waiting job
 * (`queueWaitingJob`) instead of `runnerFor` refusing it. A trial day, a highlight and a skills clip
 * keep their refusal (their requests do not queue yet).
 */
export function matchWaitsForCapacity(
  choice: RunnerChoice,
  opts: { cloudRun?: CloudRunRuntime | null } = {},
): boolean {
  const v = choice.value.trim();
  if (choice.kind !== "match" || !isCloudRunRunner(v)) return false;
  const primary =
    opts.cloudRun !== undefined
      ? opts.cloudRun
      : cloudRunSelection(v, choice.usFallback === true).primary;
  return choiceWaitsForCapacity(choice, !!primary);
}

/** Whether this environment may run the local worker (encore run / encore test only). */
export function localWorkerAllowed(env = appMeta().environment): boolean {
  return env.cloud === "local" || env.type === "test";
}

/**
 * The runner for the flag's value: "fake"; "rfdetr" on a developer machine that has the venv and
 * the weights; "batch" never (`BATCH_REFUSED`, coded `video_batch_runner_refused`);
 * "cloudrun" for a match only with a signed video privacy assessment (`assessmentSigned`, read by
 * the server: access.ts `runnerChoice`), this environment's Cloud Run job (cloudrun-config.ts) and
 * a registered allowance; "cloudrun-gpu" the same with the transfer assessment
 * (`gpuTransferAssessed`) and the environment's GPU job. A trial day (`kind: "trialDay"`) takes only
 * "fake", "cloudrun" or "cloudrun-gpu" (the caller submits a Cloud Run choice as a kind job,
 * trial-day.ts). Anything else is refused. Either way no job is created.
 */
export function runnerFor(
  value: string,
  opts: {
    files?: LocalWorkerFiles;
    spawner?: Spawner;
    allowed?: boolean;
    assessmentSigned?: boolean;
    /** `video.privacy.gpuTransferAssessed`, read by the server ("cloudrun-gpu" only). */
    gpuTransferAssessed?: boolean;
    /** `video.gpu.usFallback`, read by the server ("cloudrun-gpu" only). */
    usFallback?: boolean;
    kind?: "match" | "trialDay";
    /** Tests: the Cloud Run runtime to use (else this environment's, chosen by the value). */
    cloudRun?: CloudRunRuntime | null;
  } = {},
): VideoJobRunner {
  const v = value.trim();
  const kind = opts.kind ?? "match";
  const notTrial = kind === "trialDay" ? trialDayRefusal(v) : null;
  if (notTrial) throw APIError.failedPrecondition(notTrial);
  // A match and a trial day's analysis run on a Cloud Run job (a trial day as a kind job,
  // kind-jobs.ts); the runtime is read only when it is asked for.
  const sel = !isCloudRunRunner(v)
    ? null
    : opts.cloudRun !== undefined
      ? { primary: opts.cloudRun, fallback: null }
      : cloudRunSelection(v, opts.usFallback ?? false);
  const cloud = cloudRunRefusal(
    {
      kind,
      value: v,
      assessmentSigned: opts.assessmentSigned ?? false,
      gpuTransferAssessed: opts.gpuTransferAssessed ?? false,
    },
    !!sel?.primary,
  );
  if (cloud) throw APIError.failedPrecondition(cloud);
  if (sel?.primary) {
    // Compute time costs money too: no allowance wired, no job (allowance.ts, fail closed).
    if (!videoAllowanceRegistered()) throw APIError.failedPrecondition(VIDEO_ALLOWANCE_MISSING);
    return new CloudRunJobRunner(sel.primary, sel.fallback);
  }
  if (v === "fake") return new LocalFakeRunner();
  if (v === "rfdetr") {
    const files = opts.files ?? LOCAL_WORKER;
    if (!(opts.allowed ?? localWorkerAllowed()))
      throw APIError.failedPrecondition(`Video analysis runner "rfdetr" ${LOCAL_ONLY}`);
    if (!existsSync(files.python) || !existsSync(files.weights))
      throw APIError.failedPrecondition(
        `Video analysis runner "rfdetr" is not set up on this machine: ${LOCAL_ONLY}`,
      );
    return new LocalWorkerRunner(files, opts.spawner);
  }
  // The Doha blur rule (owner ruling 28 Nov 2026): nothing outside Doha reads an original, and
  // video is never processed on AWS. Refused outright, before any row or upload changes.
  if (v === "batch") throw coded.failedPrecondition("video_batch_runner_refused", BATCH_REFUSED);
  throw APIError.failedPrecondition(
    `Video analysis runner "${v.slice(0, 20)}" is not a runner: "fake", "cloudrun" or "cloudrun-gpu" (once the video privacy assessment is signed) or, on a developer machine, "rfdetr"`,
  );
}
