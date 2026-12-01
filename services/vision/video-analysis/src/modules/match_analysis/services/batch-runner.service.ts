import { fromPublicId, tryFromPublicId } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, files } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { noticeCoach } from "../functions/analysis-notice.function";
import { authAs } from "#lib/synthetic-auth";
import { videoAllowance, type VideoReleaseReason } from "./allowance.service";
import type { BatchClient, BatchJobView } from "../functions/batch-client.function";
import { batchRuntime, type BatchRuntime } from "./batch-config.service";
import type { CloudRunClient } from "../../cloudrun/functions/cloudrun-client.function";
import { cloudRunExecutions } from "../../cloudrun/services/cloudrun-config.service";
import { workerNonces } from "../../../infra/cache";
import { VideoBlurRow } from "../../blur/functions/blur-entities.function";
import { BLUR_UNAVAILABLE, gpuBlurRefusal } from "../../blur/functions/blur-rules.function";
import {
  consentReadTime,
  type VideoConsentSnapshot,
} from "../../consent/functions/consent-snapshot.function";
import { VideoJobRow, VideoMatchRow, type VideoJob } from "../../../database/entities/entities";
import { consentAtStart, inTenant, ingestResult } from "./pipeline.service";
import {
  attemptSeconds,
  GPU_INPUT_URL_TTL_S,
  isRemoteRunner,
  REMOTE_RUNNERS,
  WORKER_URL_TTL_S,
} from "../functions/batch-plan.function";
import { kindInput } from "../../kind/services/kind-input.service";
import {
  allowedOutputNames,
  BLUR_KIND,
  isClipKind,
  outputNamesRefusal,
  TRACKING_KIND,
  TRACKING_NAME,
} from "../../kind/functions/kind-jobs-rules.function";
import { trackingTick } from "../../video_analysis/functions/tracking-hold";
import {
  adoptTrackingFile,
  trackingAttemptSource,
} from "../../video_analysis/functions/tracking-store";
import { kindLoader } from "../../kind/functions/kind-registry.function";
import {
  academySwitchesFor,
  globalSwitchAnswer,
  killSwitchReason,
  SWITCHED_OFF,
  type KillSwitchReason,
} from "../../video_analysis/functions/kill-switch-rules.function";
import type { RunOutcome, VideoJobRunner, VideoJobSpec } from "./runner.service";
import {
  ASSESSMENT_SIGNED_FLAG,
  GPU_TRANSFER_FLAG,
  isCloudRunRunner,
  rawInputAllowed,
} from "../functions/runner-choice.function";
import {
  deriveAttemptKey,
  deriveEnrolKey,
  verifyWorkerCall,
  type WorkerCallHeaders,
} from "../functions/worker-auth.function";

/*
 * The AWS Batch runner (ADR 0045, superseded and refused at selection): GPU work in AWS, academy
 * data never stored there. The signed worker protocol, the result loading, the outputs cleanup and the poll's sweep
 * below also serve the Doha CPU job on Cloud Run (runner "cloudrun", ADR 0073; cloudrun-runner.ts),
 * where Cloud Run's execution view takes the place of Batch's. The flow, all of it re-checked on
 * the server:
 *
 *   submit    startWorkflow → BatchRunner.run: SubmitJob with the job id, the academy's public id,
 *             the callback URL and the job's enrol token (worker-auth.ts); nothing else. The job is
 *             `queued` with a deadline (queue allowance + 2 attempts of ~3x the video's length).
 *             The enrol token is visible to anyone who can describe the Batch job, so it signs
 *             `start` only, and
 *   start     is accepted ONCE per AWS Batch attempt, only while Batch itself reports that attempt
 *             starting or running: `running`, attempts = Batch's attempt number, and in return the
 *             attempt's own key (signs `input` / `outputs` / `complete`), the job spec and fresh
 *             signed GET URLs (15 minutes, WORKER_URL_TTL_S) for the video in the Doha store. A
 *             second start in the same attempt (a copied token) is refused; a spot retry's next
 *             attempt may start again.
 *   input     (V4) fresh read links for the same attempt, with the same checks as `start` (the
 *             stored file, a GPU job's usable blur), only while the runtime still runs that
 *             attempt: no worker link lives longer than 15 minutes, so a read that outlasts its
 *             links asks again instead of holding a long-lived URL.
 *   consent   a match's `start` reads its athletes' video consent again (V3, consent-snapshot.ts): the
 *             job's snapshot only narrows (a withdrawal since it was created leaves), is recorded
 *             with the time it was read (milliseconds, taken once the read answered, never before
 *             the job's earlier read), and the spec answered carries only the shirt numbers of
 *             those still consented (none without a snapshot); a failed read answers 503 (retry).
 *   switches  every call that moves a job on (`start`, `input`, `outputs`, a succeeded `complete`)
 *             reads the kill switches again (kill-switch-rules.ts): the academy's switch for the
 *             job's kind (`video.analysis` for a match), the global signed assessment and, for a
 *             GPU job, the global transfer assessment. Off: 409 `stopped` / `switched_off`, the
 *             execution cancelled, the job failed `switched_off` with no output kept and no result
 *             loaded; unreadable: 503 (the worker retries).
 *   outputs   presigned PUT URLs (15 minutes; asked again for the files still to go when an upload
 *             outlasts them) for `result.json` and, for a job that cuts clips, the
 *             `<clip or reel id>.mp4` its own stored spec names (kind-jobs-rules.ts); nothing else.
 *   complete  succeeded → the result is read back, validated and loaded exactly like the fake's
 *             (pipeline.ts `ingestResult`, as the coach who started it: a server-built caller with
 *             no grants), the allowance settled, the result object removed. failed → the job fails
 *             with the worker's code and the allowance is released. A repeat of a settled job's
 *             complete answers the settled state (idempotent); a replayed call is refused.
 *   blur      only the Doha CPU job ("cloudrun", runner-choice.ts `rawInputAllowed`) is given
 *             read links of the original in `raw/`. Every other remote runner (the GPU job
 *             "cloudrun-gpu", a "batch" row from before, any runner added later) reads ONLY a
 *             face-blurred copy made by a Doha CPU blur job first (blur.ts; ADR 0073 phase B, owner
 *             ruling 28 Nov 2026), fail closed. Its `start` is refused, and the job failed
 *             `blur_unavailable`, unless its blur succeeded, is of the current version, is of the
 *             very file the job reads and has not expired (blur-rules.ts `gpuBlurRefusal`); it then
 *             gets one signed GET of that copy in `derived/` (files `videoJobDerivedInputUrl`),
 *             never `videoJobInputUrls` of the original in `raw/`. A "batch" row never has a blur,
 *             so its start is always refused.
 *   kinds     the Doha CPU job also runs a highlight cut, a skills clip, a trial day's analysis or
 *             clips and the blur pass (kind-jobs.ts, blur.ts): `start` answers the row's kind and serves that kind's one file;
 *             `complete` hands the result to the kind's loader (kind-loaders.ts); a failure fails
 *             the kind's own records. Only a match moves a match's status or tells its coach.
 *   poll      cron every 10 minutes: past its deadline → TerminateJob, failed `timeout`, released;
 *             Batch FAILED → failed, released; Batch SUCCEEDED but no complete → the kill switches
 *             are read again first (as `complete` does: off → failed `switched_off`, nothing loaded;
 *             unreadable → left for the next round), then loaded from the stored result if there
 *             is one, else failed `no_result`.
 *   outputs   whatever the job wrote under `<tenant>/video-jobs/<job>/` (no files row) is removed
 *   cleanup   when the job settles, whatever the outcome; the poll's sweep removes it again once the
 *             job's last PUT URL has expired (a late upload) and records `outputs_cleared_at`;
 *             a consent withdrawal removes it at once but leaves the record to the sweep while a
 *             PUT URL may still be live; deleting the match removes every job's outputs first;
 *             tenant erasure removes the academy's whole prefix (platform/files erasure.ts).
 */

/** The most GPU seconds one job is metered for (the worker's own cap, worker/batch.py). */
const MAX_GPU_SECONDS = 86_400;

/** Worker failure codes accepted from `complete` (anything else is stored as worker_failed). */
export const WORKER_ERROR_CODES = [
  "weights_unavailable",
  "weights_mismatch",
  "input_unavailable",
  "input_size_mismatch",
  "worker_failed",
  "result_invalid",
  "upload_failed",
  // A highlight or trial clip cut whose re-run found other tracks than the analysis (kind-jobs.ts).
  "tracks_mismatch",
  // A skills clip while the pose engine's weights are not on the worker image.
  "engine_not_configured",
  // A blur pass whose version or parameters the worker doesn't know (worker/face_blur.py).
  "blur_version_unknown",
  // A tracking job whose spec or file the worker refused (worker/tracking_main.py, ADR 0080).
  "tracking_file_refused",
] as const;

export class BatchRunner implements VideoJobRunner {
  readonly name = "batch" as const;
  readonly needsLocalVideo = false;

  constructor(private readonly rt: BatchRuntime) {}

  async run(spec: VideoJobSpec): Promise<RunOutcome> {
    if (!spec.tenantId) throw APIError.internal("batch runner needs the job's academy");
    // No key that can read video goes here: DescribeJobs, the ECS console, task metadata and
    // CloudTrail show this environment. The enrol token only starts one attempt (module comment).
    const env = [
      { name: "VIDEO_JOB_ID", value: spec.jobId },
      { name: "VIDEO_TENANT_ID", value: spec.tenantId },
      { name: "VIDEO_CALLBACK_URL", value: this.rt.callbackUrl },
      {
        name: "VIDEO_ENROL_TOKEN",
        value: deriveEnrolKey(this.rt.secret, spec.tenantId, spec.jobId),
      },
    ];
    const r = await this.rt.client.submitJob({
      // Batch names allow letters, digits, - and _ only; the job's uuid keeps it unique.
      jobName: `vjb-${fromPublicId("videoJob", spec.jobId)}`,
      jobQueue: this.rt.target.jobQueue,
      jobDefinition: this.rt.target.jobDefinition,
      attemptDurationSeconds: attemptSeconds(spec.durationS),
      environment: env,
      tags: { app: "academorix", component: "video-worker" },
    });
    return { kind: "submitted", externalId: r.jobId };
  }
}

/** The person who started the job, as a server-built caller (no grants; tenant from our row). */
export const starterCaller = (
  tenantId: string,
  job: Pick<VideoJob, "startedBy">,
): AuthData & { tenantID: string } => ({
  ...authAs({
    tenantID: tenantId,
    ...(job.startedBy ? { userID: job.startedBy } : {}),
    name: "Video analysis (batch)",
  }),
  tenantID: tenantId,
});

async function settleJob(
  tenantId: string,
  jobId: string,
  outcome: { ok: true } | { ok: false; errorCode: string; reason: VideoReleaseReason },
): Promise<void> {
  // `failedNow` is set only when this call moved the job from queued / running to failed (a replay,
  // the poll after a callback, or a job `ingestResult` already failed, moves nothing and tells
  // nobody).
  const settled = await inTenant(tenantId, async (em) => {
    const j = await em.findOne(VideoJobRow, { id: jobId as never });
    if (!j) return null;
    let failedNow: { matchId: string; fixtureId: string } | null = null;
    let kindFailed = false;
    if (!outcome.ok && (j.status === "queued" || j.status === "running")) {
      j.status = "failed";
      j.errorCode = outcome.errorCode;
      j.finishedAt = new Date();
      if (j.kind === "match") {
        const m = await em.findOne(VideoMatchRow, { id: j.matchId as never });
        if (m && m.status === "processing") m.status = "failed";
        if (m) failedNow = { matchId: m.id as string, fixtureId: m.fixtureId as string };
      } else kindFailed = true;
    }
    j.rosterSnapshot = null;
    await em.flush();
    return { job: j, failedNow, kindFailed };
  });
  if (!settled) return;
  const { job, failedNow, kindFailed } = settled;
  // Another kind's records (reels, a trial day's assessments, a skills attempt) fail with the job.
  const loader = kindFailed ? kindLoader(job.kind) : null;
  if (kindFailed && !loader) warn("video: no loader for the job's kind", { job: jobId });
  if (loader && !outcome.ok)
    await loader.fail(tenantId, job, outcome.errorCode).catch((e) =>
      warn("video: the job's records were not failed", {
        job: jobId,
        error: e instanceof Error ? e.message : "unknown",
      }),
    );
  // A run the coach cancelled themself is not news to them.
  if (failedNow && !(!outcome.ok && outcome.errorCode === "cancelled"))
    await noticeCoach(starterCaller(tenantId, job), {
      jobId,
      outcome: "failed",
      startedBy: job.startedBy ?? null,
      ...failedNow,
    });
  // Whatever the outcome, the job's objects go now (the sweep confirms it later); a succeeded blur
  // keeps its blurred copy until the blur expires (blur.ts `sweepBlurs`).
  const keepBlurred = job.kind === BLUR_KIND && outcome.ok;
  await files.removeVideoJobOutputs({ tenantId, jobId, keepBlurred }).catch((e) =>
    warn("video: job outputs not removed yet", {
      job: jobId,
      error: e instanceof Error ? e.message : "unknown",
    }),
  );
  const a = starterCaller(tenantId, job);
  const allowance = videoAllowance();
  try {
    if (outcome.ok) await allowance.settle(a, jobId);
    else await allowance.release(a, jobId, outcome.reason);
  } catch (e) {
    // Idempotent on both sides: the next poll or a retry settles it.
    warn("video: allowance settle/release failed", {
      job: jobId,
      error: e instanceof Error ? e.message : "unknown",
    });
  }
}

/** Fail a batch job (and release its videos). */
export const failBatchJob = (
  tenantId: string,
  jobId: string,
  errorCode: string,
  reason: VideoReleaseReason = "failed",
) => settleJob(tenantId, jobId, { ok: false, errorCode, reason });

/**
 * Load a finished job's stored result (the worker's `complete`, or the poll when the call was
 * lost). False when there is no result to load.
 */
export async function loadBatchResult(tenantId: string, job: VideoJob): Promise<boolean> {
  // The outputs of the attempt that ran (the Doha bucket keeps them per attempt).
  const { result } = await files.readVideoJobResult({
    tenantId,
    jobId: job.id,
    attempt: job.attempts,
  });
  if (!result) return false;
  const a = starterCaller(tenantId, job);
  const roster = (job.rosterSnapshot ?? []).map((r) => ({ ...r, name: "" }));
  // The recorded GPU seconds follow the time the GPU was held, not only the worker's own figure: at
  // least the wall time since this attempt's accepted start (a worker, or a leaked key, can't
  // under-report the cost the job's Video Analytics reservation stands for).
  const held = job.startedAt ? Math.ceil((Date.now() - job.startedAt.getTime()) / 1000) : 0;
  if (typeof result.gpuSeconds === "number")
    result.gpuSeconds = Math.min(MAX_GPU_SECONDS, Math.max(result.gpuSeconds, held));
  if (job.kind !== "match") return loadKindJob(tenantId, job, result);
  try {
    await ingestResult(a, job.id, result, {
      fixtureId: "",
      teamId: "",
      sportKey: "",
      teamSide: "home",
      startsAt: "",
      venue: "",
      roster,
    });
  } catch (e) {
    // ingestResult fails the job itself for a refused result (invalid, not metered): give the
    // videos back. Anything else (a service briefly down) leaves the job running and the result
    // stored, so the next poll loads it again.
    const now = await inTenant(tenantId, (em) => em.findOne(VideoJobRow, { id: job.id as never }));
    if (now?.status === "failed")
      await failBatchJob(tenantId, job.id, now.errorCode ?? "invalid_result");
    throw e;
  }
  // The tracking file (ADR 0080): copied into the match's slot before the job's outputs go; best
  // effort (a match without one only loses the recompute).
  const adopted = job.matchId ? await adoptTrackingFile(a, job) : false;
  await settleJob(tenantId, job.id, { ok: true });
  if (adopted && job.matchId) await trackingTick(tenantId, String(job.matchId));
  return true;
}

/**
 * Another kind's result: its loader stores it as the person who started the job; the job then
 * succeeds with the compute seconds it held and is settled. A refused result fails the job and its
 * records (and answers the worker 422); anything else (a service briefly down) leaves the job
 * running and the result stored, so the next poll loads it again (each loader skips what it has
 * already stored).
 */
async function loadKindJob(
  tenantId: string,
  job: VideoJob,
  result: Record<string, unknown>,
): Promise<boolean> {
  // The loaders register at module load (kind-loaders.ts, imported by the worker endpoint); none
  // registered is a deploy fault, not the worker's: the job stays running and the poll retries.
  const loader = kindLoader(job.kind);
  if (!loader) throw APIError.unavailable("this kind of video work has no loader yet");
  const refused = await loader.load(tenantId, job, result);
  if (refused) {
    await failBatchJob(tenantId, job.id, refused);
    throw APIError.invalidArgument(`result refused: ${refused}`);
  }
  const seconds =
    typeof result.gpuSeconds === "number" && Number.isInteger(result.gpuSeconds)
      ? Math.max(0, result.gpuSeconds)
      : 0;
  await inTenant(tenantId, (em) =>
    em.nativeUpdate(
      VideoJobRow,
      { id: job.id as never, status: "running" },
      { status: "succeeded", stage: "metrics", gpuSeconds: seconds, finishedAt: new Date() },
    ),
  );
  await settleJob(tenantId, job.id, { ok: true });
  return true;
}

// --- the kill switches -------------------------------------------------------------------------

/**
 * A global switch from the store: on only when an operator set it there; null when it can't be
 * read (the call failed, or only the catalogue default was served): the caller answers 503 and the
 * worker retries, never a stop decided on a guess (kill-switch-rules.ts `globalSwitchAnswer`).
 */
async function globalSwitch(
  key: typeof ASSESSMENT_SIGNED_FLAG | typeof GPU_TRANSFER_FLAG,
): Promise<boolean | null> {
  try {
    return globalSwitchAnswer(await config.platformCapabilityFlag({ key }));
  } catch {
    return null;
  }
}

/**
 * The kill switches as they stand now for this job (kill-switch-rules.ts): why it must stop, null
 * while every switch it answers to is on, or "unknown" when a switch can't be read (the caller
 * retries; nothing is decided on a guess).
 */
export async function jobSwitches(
  tenantId: string,
  job: VideoJob,
): Promise<KillSwitchReason | null | "unknown"> {
  let blurOwner: string | null = null;
  if (job.kind === BLUR_KIND) {
    const b = await inTenant(tenantId, (em) => em.findOne(VideoBlurRow, { id: job.ownerId ?? "" }));
    blurOwner = b ? b.ownerId : null;
  }
  const keys = academySwitchesFor(job.kind, blurOwner);
  const who = { authData: starterCaller(tenantId, job) };
  let academyOn = keys !== null;
  try {
    for (const key of keys ?? []) {
      const f = await config.capabilityFlag({ key }, who);
      // A catalogue default served while the store can't be read decides nothing (retry).
      if (f.source !== "store") return "unknown";
      if (!f.on) academyOn = false;
    }
  } catch {
    return "unknown";
  }
  const [assessmentSigned, gpuTransferAssessed] = await Promise.all([
    globalSwitch(ASSESSMENT_SIGNED_FLAG),
    globalSwitch(GPU_TRANSFER_FLAG),
  ]);
  if (assessmentSigned === null || gpuTransferAssessed === null) return "unknown";
  return killSwitchReason(job.runner, { academyOn, assessmentSigned, gpuTransferAssessed });
}

/**
 * A worker call on a job whose switch is off now: the execution is cancelled with its own runtime,
 * the job fails `switched_off` (outputs removed, videos given back, no result loaded) and the
 * worker is told to stop. Null while every switch is on; 503 while a switch can't be read.
 */
async function killSwitchStop(
  tenantId: string,
  job: VideoJob,
  views: AttemptViews,
): Promise<WorkerReply | null> {
  const why = await jobSwitches(tenantId, job);
  if (why === null) return null;
  if (why === "unknown") return reply(503, { error: "not ready" });
  warn("video: job stopped by a kill switch", { job: job.id, reason: why });
  if (job.externalId && isCloudRunRunner(job.runner) && views.cloudRun)
    await views.cloudRun
      .cancelExecution(job.externalId)
      .catch((e) => warn("video: cloud run cancel failed", { job: job.id, error: String(e) }));
  if (job.externalId && job.runner === "batch" && views.batch)
    await views.batch
      .terminateJob(job.externalId, "Academorix: switched off")
      .catch((e) => warn("video: terminate failed", { job: job.id, error: String(e) }));
  await failBatchJob(tenantId, job.id, SWITCHED_OFF, "cancelled");
  return reply(409, { error: "stopped", code: SWITCHED_OFF });
}

/**
 * The poll's read of the kill switches before it loads a finished job's stored result (the
 * worker's `complete` was lost), the same read `complete` makes: off → the job fails
 * `switched_off` (its outputs removed, its videos given back, the result never loaded) and
 * "stopped"; unreadable → "wait" (left for the next round, nothing decided on a guess); every
 * switch on → "load".
 */
export async function pollSwitchGate(
  tenantId: string,
  job: VideoJob,
): Promise<"load" | "stopped" | "wait"> {
  const why = await jobSwitches(tenantId, job);
  if (why === "unknown") return "wait";
  if (why === null) return "load";
  warn("video: finished job stopped by a kill switch at the poll", { job: job.id, reason: why });
  await failBatchJob(tenantId, job.id, SWITCHED_OFF, "cancelled");
  return "stopped";
}

// --- the worker's signed calls ----------------------------------------------------------------

export interface WorkerReply {
  status: number;
  body: Record<string, unknown>;
}

const reply = (status: number, body: Record<string, unknown>): WorkerReply => ({ status, body });
const MAX_BODY = 64 * 1024;

/** One signed worker call (raw body + headers); see the module comment for the actions. */
export async function handleWorkerCall(
  rawBody: string,
  headers: WorkerCallHeaders,
  rt: { secret: string | null; client?: BatchClient | null; cloudRun?: CloudRunClient | null },
  nowS = Math.floor(Date.now() / 1000),
): Promise<WorkerReply> {
  if (!rt.secret) return reply(503, { error: "not configured" });
  if (rawBody.length > MAX_BODY) return reply(413, { error: "too large" });
  let msg: Record<string, unknown>;
  try {
    msg = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return reply(400, { error: "malformed" });
  }
  const tenantId = typeof msg.tenantId === "string" ? msg.tenantId : "";
  const jobId = typeof msg.jobId === "string" ? msg.jobId : "";
  if (msg.v !== 1 || !tryFromPublicId("tenant", tenantId) || !tryFromPublicId("videoJob", jobId))
    return reply(400, { error: "malformed" });
  // `start` is signed with the enrol key; everything else with the current attempt's key, which
  // exists only once a start was accepted (attempts ≥ 1). An unknown job verifies against a key
  // nobody holds, so it reads as a bad signature (no existence leak).
  let keyHex: string;
  if (msg.action === "start") keyHex = deriveEnrolKey(rt.secret, tenantId, jobId);
  else {
    const row = await inTenant(tenantId, (em) => em.findOne(VideoJobRow, { id: jobId as never }));
    keyHex = deriveAttemptKey(
      rt.secret,
      tenantId,
      jobId,
      row && row.attempts > 0 ? row.attempts : -1,
    );
  }
  const auth = await verifyWorkerCall({
    keyHex,
    headers,
    body: rawBody,
    nowS,
    seen: async (nonce) => {
      try {
        await workerNonces.setIfNotExists({ job: jobId, nonce }, "1");
        return false;
      } catch {
        return true; // exists (a replay) or the store refused: either way, not accepted
      }
    },
  });
  if (!auth.ok) return reply(auth.reason === "replayed" ? 409 : 401, { error: auth.reason });

  try {
    return await dispatchWorkerCall(tenantId, jobId, msg, nowS, rt.secret, {
      batch: rt.client ?? null,
      cloudRun: rt.cloudRun ?? null,
    });
  } catch (e) {
    // A refusal from a service we call is the worker's 4xx (it stops); anything else is a 5xx
    // (it retries with a fresh signature).
    if (e instanceof APIError) {
      const status =
        e.code === "not_found"
          ? 404
          : e.code === "invalid_argument"
            ? 400
            : e.code === "failed_precondition"
              ? 409
              : 0;
      if (status) return reply(status, { error: e.code });
    }
    throw e;
  }
}

/** The runtimes that say which attempt a job is on (Batch's job view, Cloud Run's execution). */
interface AttemptViews {
  batch: BatchClient | null;
  cloudRun: CloudRunClient | null;
}

/**
 * Which attempt of the job is running now, from the runtime's own view: Batch STARTING / RUNNING
 * (attempts ended + 1), or a Cloud Run execution that is running (retries + 1). A pending Cloud
 * Run execution answers 503 (the worker retries shortly); anything finished, 409.
 */
async function runningAttempt(
  job: VideoJob,
  views: AttemptViews,
): Promise<{ attempt: number } | { status: number; error: string }> {
  if (!job.externalId) return { status: 503, error: "not ready" };
  if (isCloudRunRunner(job.runner)) {
    if (!views.cloudRun) return { status: 503, error: "not ready" };
    const v = await views.cloudRun.getExecution(job.externalId);
    if (!v || v.state === "pending") return { status: 503, error: "not ready" };
    if (v.state !== "running") return { status: 409, error: "attempt not running" };
    return { attempt: v.retried + 1 };
  }
  if (!views.batch) return { status: 503, error: "not ready" };
  const [view] = await views.batch.describeJobs([job.externalId]);
  if (!view) return { status: 503, error: "not ready" };
  if (view.status !== "STARTING" && view.status !== "RUNNING")
    return { status: 409, error: "attempt not running" };
  return { attempt: (view.attemptsEnded ?? 0) + 1 };
}

/**
 * The one file this attempt reads, as fresh signed links (`start`, and the worker's `input`
 * refresh): the match video, the trial session's video or the skills clip, from our rows; gone (the
 * raw video's 30 days ended) fails the job. Only the Doha CPU job reads the original; every other
 * runner (GPU, "batch", anything added later) reads ONLY the face-blurred copy of THIS file, made
 * in Doha by a blur the rules vouch for (ADR 0073 phase B), or is refused; every link lives 15
 * minutes.
 */
async function attemptInput(
  tenantId: string,
  job: VideoJob,
  nowS: number,
): Promise<
  | { parts: { partNumber: number; url: string; sizeBytes: number }[]; expiresAt: string }
  | { refused: WorkerReply }
> {
  // A tracking job (ADR 0080) reads the match's tracking file and nothing else, on the Doha CPU job
  // only: never a video, never another runner.
  if (job.kind === TRACKING_KIND) {
    const file = job.runner === "cloudrun" ? await trackingAttemptSource(tenantId, job) : null;
    if (!file) {
      await failBatchJob(tenantId, job.id, "input_unavailable");
      return { refused: reply(409, { error: "tracking file not stored" }) };
    }
    return files.videoJobTrackingInputUrl({
      tenantId,
      ownerId: file.ownerId,
      fileId: file.fileId,
      ttlSeconds: WORKER_URL_TTL_S,
    });
  }
  const source = await kindInput(tenantId, job);
  if (!source) {
    await failBatchJob(tenantId, job.id, "input_unavailable");
    return { refused: reply(409, { error: "video not stored" }) };
  }
  // Fail closed: the original goes to the Doha CPU job only, never to a runner outside Doha.
  if (rawInputAllowed(job.runner))
    return files.videoJobInputUrls({
      tenantId,
      ownerId: source.ownerId,
      fileId: source.fileId,
      ttlSeconds: WORKER_URL_TTL_S,
    });
  const blur = job.blurId
    ? await inTenant(tenantId, (em) => em.findOne(VideoBlurRow, { id: job.blurId }))
    : null;
  const refused = gpuBlurRefusal(blur, source.fileId, new Date(nowS * 1000));
  if (refused || !blur?.jobId || !blur.jobAttempt) {
    warn("video: job outside doha refused without a usable blur", {
      job: job.id,
      runner: job.runner.slice(0, 20),
      reason: refused,
    });
    await failBatchJob(tenantId, job.id, BLUR_UNAVAILABLE);
    return { refused: reply(409, { error: "blur unavailable" }) };
  }
  // The per-job log: the blur version this attempt ran on.
  await inTenant(tenantId, (em) =>
    em.nativeUpdate(VideoJobRow, { id: job.id }, { blurVersion: blur.blurVersion }),
  );
  return files.videoJobDerivedInputUrl({
    tenantId,
    jobId: blur.jobId,
    attempt: blur.jobAttempt,
    ttlSeconds: GPU_INPUT_URL_TTL_S,
  });
}

async function dispatchWorkerCall(
  tenantId: string,
  jobId: string,
  msg: Record<string, unknown>,
  nowS: number,
  secret: string,
  views: AttemptViews,
): Promise<WorkerReply> {
  const job = await inTenant(tenantId, (em) => em.findOne(VideoJobRow, { id: jobId as never }));
  if (!job || !isRemoteRunner(job.runner)) return reply(404, { error: "not found" });
  const settled = job.status === "succeeded" || job.status === "failed";

  switch (msg.action) {
    case "start": {
      if (settled) return reply(409, { error: "job settled", status: job.status });
      if (job.deadlineAt && job.deadlineAt.getTime() < nowS * 1000)
        return reply(409, { error: "deadline passed" });
      const stopped = await killSwitchStop(tenantId, job, views);
      if (stopped) return stopped;
      // The runtime's own view decides which attempt this is (5xx: the worker retries shortly).
      const seen = await runningAttempt(job, views);
      if (!("attempt" in seen)) return reply(seen.status, { error: seen.error });
      const attempt = seen.attempt;
      // V3: a match's consent is read again before the attempt is taken (a failed read is retried).
      let consent: VideoConsentSnapshot | null = null;
      // When it was read: the millisecond clock once the read has answered, never the
      // whole-second `nowS` of the signature check (a stamp up to 999 ms early could sit before
      // the creation read or before a withdrawal this read saw), and never before the job's
      // earlier read (consent-snapshot.ts `consentReadTime`).
      let consentReadAt: Date | null = null;
      if (job.kind === "match")
        try {
          consent = await consentAtStart(starterCaller(tenantId, job), job);
          consentReadAt = consentReadTime(job.consentReadAt, Date.now());
        } catch {
          return reply(503, { error: "not ready" });
        }
      // Once per attempt, atomically: a copied enrol token can't start the same attempt again.
      const won = await inTenant(tenantId, (em) =>
        em.nativeUpdate(
          VideoJobRow,
          {
            id: jobId as never,
            attempts: { $lt: attempt },
            status: { $in: ["queued", "running"] },
          },
          { status: "running", attempts: attempt, startedAt: new Date(nowS * 1000) },
        ),
      );
      if (won !== 1) return reply(409, { error: "attempt already started" });
      const input = await attemptInput(tenantId, job, nowS);
      if ("refused" in input) return input.refused;
      let spec: Record<string, unknown> = job.workerSpec ?? {};
      if (job.kind === "match") {
        // Only the still-consented players' numbers are read (none without a snapshot); the job
        // records the consent this attempt ran under and when it was read, with the spec it got.
        spec = { ...spec, squadNumbers: consent ? [...consent.numbers] : [] };
        await inTenant(tenantId, (em) =>
          em.nativeUpdate(
            VideoJobRow,
            { id: jobId },
            {
              workerSpec: spec,
              ...(consent && consentReadAt ? { consentRecord: consent, consentReadAt } : {}),
            },
          ),
        );
      }
      return reply(200, {
        // This attempt's key: in this HTTPS answer only, never stored, logged or in Batch.
        key: deriveAttemptKey(secret, tenantId, jobId, attempt),
        kind: job.kind,
        spec,
        input: input.parts,
        expiresAt: input.expiresAt,
      });
    }
    case "input": {
      // V4: fresh read links for the attempt that is running, never for another one (the key is
      // this attempt's; the runtime must still run it). Same checks as start, same 15 minutes.
      if (job.status !== "running") return reply(409, { error: "job not running" });
      if (job.deadlineAt && job.deadlineAt.getTime() < nowS * 1000)
        return reply(409, { error: "deadline passed" });
      const seen = await runningAttempt(job, views);
      if (!("attempt" in seen)) return reply(seen.status, { error: seen.error });
      if (seen.attempt !== job.attempts) return reply(409, { error: "attempt not running" });
      const stopped = await killSwitchStop(tenantId, job, views);
      if (stopped) return stopped;
      const input = await attemptInput(tenantId, job, nowS);
      if ("refused" in input) return input.refused;
      return reply(200, { input: input.parts, expiresAt: input.expiresAt });
    }
    case "outputs": {
      if (job.status !== "running") return reply(409, { error: "job not running" });
      const list = Array.isArray(msg.outputs) ? (msg.outputs as { name?: unknown }[]) : [];
      const names = [...new Set(list.map((o) => (typeof o?.name === "string" ? o.name : "")))];
      // Only what this job's own stored spec allows (the result; a clip job's clips and reels).
      if (outputNamesRefusal(job.kind, job.workerSpec, names))
        return reply(400, { error: "unknown output name" });
      // No upload link for a job whose switch is off now: it ends without writing anything.
      const stopped = await killSwitchStop(tenantId, job, views);
      if (stopped) return stopped;
      const out = await files.videoJobOutputUrls({
        tenantId,
        jobId,
        names,
        clips: isClipKind(job.kind),
        blur: job.kind === BLUR_KIND,
        // A match with the tracking store on, or a rewrite: the result and the tracking file.
        tracking: allowedOutputNames(job.kind, job.workerSpec).has(TRACKING_NAME),
        // This attempt's own outputs (the Doha bucket keeps them per attempt).
        attempt: job.attempts,
      });
      return reply(200, out as unknown as Record<string, unknown>);
    }
    case "complete": {
      if (settled) return reply(200, { ok: true, status: job.status, duplicate: true });
      if (msg.status === "failed") {
        const code = String(msg.errorCode ?? "");
        const errorCode = (WORKER_ERROR_CODES as readonly string[]).includes(code)
          ? code
          : "worker_failed";
        await failBatchJob(tenantId, jobId, errorCode);
        return reply(200, { ok: true, status: "failed" });
      }
      if (msg.status !== "succeeded") return reply(400, { error: "malformed" });
      if (job.status !== "running") return reply(409, { error: "job not running" });
      // Switched off since: the stored result is never loaded (the job's outputs go with it).
      const stopped = await killSwitchStop(tenantId, job, views);
      if (stopped) return stopped;
      try {
        if (!(await loadBatchResult(tenantId, job))) {
          await failBatchJob(tenantId, jobId, "no_result");
          return reply(422, { error: "no result" });
        }
      } catch {
        return reply(422, { error: "result refused" });
      }
      return reply(200, { ok: true, status: "succeeded" });
    }
    default:
      return reply(400, { error: "malformed" });
  }
}

// --- the poll ---------------------------------------------------------------------------------

export interface PollOutcome {
  checked: number;
  timedOut: number;
  failed: number;
  loaded: number;
  /** Settled jobs whose outputs the sweep removed (runBatchPoll only). */
  outputsCleared?: number;
}

/** One academy's open batch jobs against Batch's own view (the callback's fallback). */
export async function pollTenant(
  tenantId: string,
  rt: BatchRuntime,
  now = new Date(),
): Promise<PollOutcome> {
  const out: PollOutcome = { checked: 0, timedOut: 0, failed: 0, loaded: 0 };
  const open = await inTenant(tenantId, (em) =>
    em.find(VideoJobRow, { runner: "batch", status: { $in: ["queued", "running"] } }),
  );
  if (!open.length) return out;
  out.checked = open.length;
  const live: VideoJob[] = [];
  for (const j of open) {
    // A job whose submission was never recorded still ends: a day after it was created.
    const deadline = j.deadlineAt ?? new Date(j.createdAt.getTime() + 86_400_000);
    if (deadline.getTime() < now.getTime()) {
      if (j.externalId)
        await rt.client
          .terminateJob(j.externalId, "Academorix: deadline passed")
          .catch((e) => warn("video: terminate failed", { job: j.id, error: String(e) }));
      await failBatchJob(tenantId, j.id, "timeout");
      out.timedOut++;
    } else if (j.externalId) live.push(j);
  }
  const views = new Map<string, BatchJobView>();
  for (let i = 0; i < live.length; i += 100)
    for (const v of await rt.client.describeJobs(live.slice(i, i + 100).map((j) => j.externalId!)))
      views.set(v.jobId, v);
  for (const j of live) {
    const v = views.get(j.externalId!);
    if (!v) continue;
    if (v.status === "FAILED") {
      // Batch gave up (attempts exhausted, its own timeout, or a container error).
      const timeout = /timeout/i.test(v.statusReason ?? "");
      await failBatchJob(tenantId, j.id, timeout ? "timeout" : "worker_failed");
      out.failed++;
    } else if (v.status === "SUCCEEDED" && j.status === "running") {
      // Switched off since: the stored result is never loaded (unreadable: the next round).
      const gate = await pollSwitchGate(tenantId, j);
      if (gate === "wait") continue;
      if (gate === "stopped") {
        out.failed++;
        continue;
      }
      try {
        if (await loadBatchResult(tenantId, j)) out.loaded++;
        else {
          await failBatchJob(tenantId, j.id, "no_result");
          out.failed++;
        }
      } catch {
        out.failed++;
      }
    }
  }
  return out;
}

/** A presigned PUT URL lives 15 minutes (platform/files); the sweep waits a little longer. */
export const OUTPUTS_SWEEP_GRACE_MS = 20 * 60_000;

/**
 * Settled batch jobs whose outputs aren't confirmed gone, once their last PUT URL has expired:
 * remove the job's prefix (a late upload included) and record it. Runs with the poll.
 */
export async function sweepJobOutputs(tenantId: string, now = new Date()): Promise<number> {
  const due = await inTenant(tenantId, (em) =>
    em.find(
      VideoJobRow,
      {
        runner: { $in: [...REMOTE_RUNNERS] },
        status: { $in: ["succeeded", "failed"] },
        outputsClearedAt: null,
        finishedAt: { $lte: new Date(now.getTime() - OUTPUTS_SWEEP_GRACE_MS) },
      },
      { limit: 200 },
    ),
  );
  let cleared = 0;
  for (const j of due) {
    // A succeeded blur keeps its copy until it expires (blur.ts `sweepBlurs` removes it then).
    const keepBlurred = j.kind === BLUR_KIND && j.status === "succeeded";
    await files.removeVideoJobOutputs({ tenantId, jobId: j.id, keepBlurred });
    await inTenant(tenantId, (em) =>
      em.nativeUpdate(VideoJobRow, { id: j.id as never }, { outputsClearedAt: now }),
    );
    cleared++;
  }
  return cleared;
}

/** A match is about to be deleted (its job rows go with it): remove every job's outputs first. */
export async function purgeMatchJobOutputs(tenantId: string, matchId: string): Promise<number> {
  const jobs = await inTenant(tenantId, (em) =>
    em.find(VideoJobRow, { matchId: matchId as never, runner: { $in: [...REMOTE_RUNNERS] } }),
  );
  for (const j of jobs) await files.removeVideoJobOutputs({ tenantId, jobId: j.id });
  return jobs.length;
}

/** A match is deleted or its analysis cancelled: stop its open remote jobs, give their videos back. */
export async function cancelOpenBatchJobs(tenantId: string, matchId: string): Promise<number> {
  const open = await inTenant(tenantId, (em) =>
    em.find(VideoJobRow, {
      matchId: matchId as never,
      runner: { $in: [...REMOTE_RUNNERS] },
      status: { $in: ["queued", "running"] },
    }),
  );
  const stopped = await cancelOpenJobs(
    tenantId,
    open.map((j) => j.id),
    "Academorix: analysis deleted",
  );
  return stopped.length;
}

/**
 * Stop these remote jobs if they are still open (read again here, so a job that settled meanwhile
 * is left alone): terminate or cancel each one's execution with its own runtime, fail it
 * `cancelled` (its outputs go, its videos are given back). Returns the ids of those it stopped.
 */
export async function cancelOpenJobs(
  tenantId: string,
  jobIds: readonly string[],
  note: string,
): Promise<string[]> {
  if (!jobIds.length) return [];
  const open = await inTenant(tenantId, (em) =>
    em.find(VideoJobRow, {
      id: { $in: [...jobIds] },
      runner: { $in: [...REMOTE_RUNNERS] },
      status: { $in: ["queued", "running"] },
    }),
  );
  if (!open.length) return [];
  const rt = batchRuntime();
  // Each execution goes to its own job's client (the CPU job, the EU or the US GPU job).
  const cr = cloudRunExecutions();
  for (const j of open) {
    if (j.runner === "batch" && rt && j.externalId)
      await rt.client
        .terminateJob(j.externalId, note)
        .catch((e) => warn("video: terminate failed", { job: j.id, error: String(e) }));
    if (isCloudRunRunner(j.runner) && cr && j.externalId)
      await cr
        .cancelExecution(j.externalId)
        .catch((e) => warn("video: cloud run cancel failed", { job: j.id, error: String(e) }));
    await failBatchJob(tenantId, j.id, "cancelled", "cancelled");
  }
  return open.map((j) => j.id);
}

/**
 * Settled remote jobs whose outputs are not confirmed gone yet: remove them now (a consent
 * withdrawal never waits for the sweep). Only a job whose last PUT URL has expired (settled at
 * least OUTPUTS_SWEEP_GRACE_MS ago) is recorded cleared; a job that settled more recently (one
 * this withdrawal just cancelled) keeps `outputs_cleared_at` empty, so the poll's sweep removes a
 * late upload into its prefix once the URL has expired, instead of the bucket's 2-day lifecycle.
 * Returns the ids of the jobs whose outputs it removed something of, or recorded cleared.
 */
export async function clearJobOutputsNow(
  tenantId: string,
  jobIds: readonly string[],
  now = new Date(),
): Promise<string[]> {
  if (!jobIds.length) return [];
  const due = await inTenant(tenantId, (em) =>
    em.find(VideoJobRow, {
      id: { $in: [...jobIds] },
      runner: { $in: [...REMOTE_RUNNERS] },
      status: { $in: ["succeeded", "failed"] },
      outputsClearedAt: null,
    }),
  );
  const expiredBefore = now.getTime() - OUTPUTS_SWEEP_GRACE_MS;
  const cleared: string[] = [];
  for (const j of due) {
    const { removed } = await files.removeVideoJobOutputs({ tenantId, jobId: j.id });
    const urlsExpired = !!j.finishedAt && j.finishedAt.getTime() <= expiredBefore;
    if (urlsExpired)
      await inTenant(tenantId, (em) =>
        em.nativeUpdate(VideoJobRow, { id: j.id }, { outputsClearedAt: now }),
      );
    if (removed > 0 || urlsExpired) cleared.push(j.id);
  }
  return cleared;
}
