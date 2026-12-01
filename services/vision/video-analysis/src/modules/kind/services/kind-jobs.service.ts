// Academorix file contract:
// Purpose: submits a highlight cut, a skills clip or a trial day's analysis or clips as one Cloud Run job (the Doha CPU job "cloudrun", or the EU GPU job "cloudrun-gpu") — a `video_jobs` row of its kind, footage metered, the same open-job cap and reservation rules as a match.
// Boundary: hands Cloud Run only ids, the callback URL and the job's enrol token (cloudrun-runner.ts); the worker's spec is stored on our row and served at its signed start; tenant and starter come from the caller, never from the worker.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { newPublicId } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";

import type { AuthData } from "#lib/auth-data";
import {
  allowanceFor,
  allowanceMinutes,
  VIDEO_ALLOWANCE_MISSING,
  videoAllowanceRegistered,
} from "../../match_analysis/services/allowance.service";
import { deadlineFor } from "../../match_analysis/functions/batch-plan.function";
import { blurForGpuJob } from "../../blur/services/blur-hold.service";
import { blurReady } from "../../blur/functions/blur-rules.function";
import type { CloudRunRuntime } from "../../cloudrun/services/cloudrun-config.service";
import { CloudRunJobRunner } from "../../cloudrun/services/cloudrun-runner.service";
import type { VideoConsentSnapshot } from "../../consent/functions/consent-snapshot.function";
import { VideoJobRow } from "../../../database/entities/entities";
import { kindInput } from "./kind-input.service";
import {
  BLUR_KIND,
  footageMinutesFor,
  footageSecondsOf,
  MATCH_KINDS,
  TRACKING_KIND,
  type VideoJobKind,
} from "../functions/kind-jobs-rules.function";
import {
  inTenant,
  MAX_OPEN_BATCH_JOBS,
  openRemoteJobs,
  tooManyOpenJobs,
} from "../../match_analysis/services/pipeline.service";
import { CLOUDRUN, CLOUDRUN_GPU } from "../../match_analysis/functions/runner-choice.function";

/*
 * Every kind but a match is submitted here when its flag says "cloudrun" (the kind's own selection
 * refused it first unless the server read the video privacy assessment as signed and this
 * environment has its Cloud Run job, runner-choice.ts). The flow is the match's (batch-runner.ts):
 * the row waits `queued` until the worker's signed `start`, which answers the spec stored here and
 * short-lived read URLs for the one file of this kind (kind-input.ts); the worker's `outputs` may
 * name only what the stored spec allows (kind-jobs-rules.ts); `complete` hands the result to the
 * kind's loader (kind-loaders.ts) as the person who started it.
 *
 * Metering: the footage seconds the job reads and the footage minutes it is metered for are
 * recorded on the row when it is created (kind-jobs-rules.ts `footageMinutesFor`). A kind metered
 * in footage minutes reserves them on the Video Analytics allowance first, like a match; a kind
 * metered 0 reserves nothing. No price is applied here.
 */

type Caller = AuthData & { tenantID: string };

export interface KindJobInput {
  kind: Exclude<VideoJobKind, "match">;
  /** The record the job works for (first reel, trial assessment, skills attempt, trial session). */
  ownerId: string;
  /** The match a highlight cut reads; null for the kinds that have no match. */
  matchId: string | null;
  /** The length of the footage the worker reads (seconds; null while unknown). */
  footageS: number | null;
  /** What the worker gets at its signed start: sizes, ids of clips and tracks, never a person. */
  workerSpec: Record<string, unknown>;
  /**
   * The consent read server-side for this job (V3, consent-snapshot.ts): recorded on the row with
   * the time it was read. A trial day's analysis always carries one.
   */
  consent?: VideoConsentSnapshot;
}

/**
 * Create the job row and run one Cloud Run execution for it. Refused (before any row) without a
 * registered allowance, or when the academy already has its open remote jobs. A submission that
 * Cloud Run refuses leaves the row failed `runner_failed` and its minutes given back; the caller
 * fails its own records.
 */
export async function submitCloudRunKindJob(
  a: Caller,
  input: KindJobInput,
  rt: CloudRunRuntime,
  runner: CloudRunJobRunner = new CloudRunJobRunner(rt),
): Promise<string> {
  // CPU time in Doha costs money: no allowance wired, no job (allowance.ts, fail closed).
  if (!videoAllowanceRegistered()) throw APIError.failedPrecondition(VIDEO_ALLOWANCE_MISSING);
  // A blur may keep its match (a match's video) or not; a highlight cut keeps its match; the rest none.
  if (input.kind !== BLUR_KIND && (input.matchId !== null) !== MATCH_KINDS.includes(input.kind))
    throw APIError.internal("a highlight cut keeps its match; other kinds have none");
  // The blur pass never leaves Doha: only the CPU job runs it. Nor does tracking work (ADR 0080).
  if (input.kind === BLUR_KIND && runner.name !== CLOUDRUN)
    throw APIError.internal("the blur pass runs on the Doha CPU job only");
  if (input.kind === TRACKING_KIND && runner.name !== CLOUDRUN)
    throw APIError.internal("tracking work runs on the Doha CPU job only");
  if ((await inTenant(a.tenantID, openRemoteJobs)) >= MAX_OPEN_BATCH_JOBS) throw tooManyOpenJobs();
  // GPU work reads only a face-blurred copy made in Doha first (blur.ts, ADR 0073 phase B): find or
  // start the blur of the very file this job reads before anything is reserved.
  let blur: Awaited<ReturnType<typeof blurForGpuJob>> | null = null;
  if (runner.name === CLOUDRUN_GPU) {
    const source = await kindInput(a.tenantID, {
      kind: input.kind,
      matchId: input.matchId,
      ownerId: input.ownerId,
      workerSpec: input.workerSpec,
    });
    if (!source) throw APIError.failedPrecondition("Upload the video first");
    blur = await blurForGpuJob(a, source, input.footageS);
  }
  const jobId = newPublicId("videoJob");
  const footageSeconds = footageSecondsOf(input.footageS);
  const footageMinutes = footageMinutesFor(input.kind, runner.name, footageSeconds);
  const allowance = allowanceFor(runner.name);
  if (footageMinutes > 0) await allowance.reserve(a, jobId, allowanceMinutes(input.footageS));
  const created = await inTenant(a.tenantID, async (em) => {
    // The same lock as a match's start: two submissions at once can't both pass the cap.
    await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
      `video-batch-open:${a.tenantID}`,
    ]);
    if ((await openRemoteJobs(em)) >= MAX_OPEN_BATCH_JOBS) return false;
    em.create(VideoJobRow, {
      id: jobId,
      tenantId: a.tenantID as never,
      matchId: input.matchId as never,
      kind: input.kind,
      ownerId: input.ownerId,
      stage: "frames",
      status: "queued",
      attempts: 0,
      runner: runner.name,
      gpuSeconds: 0,
      credits: 0,
      footageSeconds,
      footageMinutes,
      errorCode: null,
      createdAt: new Date(),
      startedAt: null,
      finishedAt: null,
      externalId: null,
      startedBy: a.userID as never,
      deadlineAt: null,
      workerSpec: input.workerSpec,
      rosterSnapshot: null,
      outputsClearedAt: null,
      blurId: blur ? blur.id : null,
      blurVersion: blur ? blur.blurVersion : null,
      consentRecord: input.consent ?? null,
      consentReadAt: input.consent ? new Date() : null,
    });
    await em.flush();
    return true;
  });
  if (!created) {
    if (footageMinutes > 0) await allowance.release(a, jobId, "cancelled").catch(() => undefined);
    throw tooManyOpenJobs();
  }
  // Held on its blur: no execution until the blurred copy is ready (blur.ts runs it then).
  if (blur && !blurReady(blur)) return jobId;
  try {
    const r = await runner.runKind({
      jobId,
      tenantId: a.tenantID,
      durationS: input.footageS,
    });
    await inTenant(a.tenantID, async (em) => {
      const j = await em.findOneOrFail(VideoJobRow, { id: jobId as never });
      j.externalId = r.externalId;
      j.deadlineAt = deadlineFor(new Date(), input.footageS);
      await em.flush();
    });
  } catch (e) {
    await inTenant(a.tenantID, (em) =>
      em.nativeUpdate(
        VideoJobRow,
        { id: jobId as never, status: { $in: ["queued", "running"] } },
        { status: "failed", errorCode: "runner_failed", finishedAt: new Date() },
      ),
    );
    if (footageMinutes > 0)
      await allowance.release(a, jobId, "failed").catch((x) =>
        warn("video: allowance release failed", {
          job: jobId,
          error: x instanceof Error ? x.message : "unknown",
        }),
      );
    throw e;
  }
  return jobId;
}
