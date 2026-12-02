// Academorix file contract:
// Purpose: the Doha face-blur pass before any GPU job (ADR 0073 phase B, owner ruling 28 Nov 2026): finds or starts the blur of a stored file on the Doha CPU job, holds the GPU jobs that wait on it, loads its result, releases its held GPU jobs once the copy is ready (or fails them when it is not), and removes expired copies.
// Boundary: acts for the person who started the GPU work (tenant from the caller or our own rows, never from a worker); stores ids, codes and counts only; the blurred copy's object key is built by platform/files from the blur job's ids.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { newPublicId } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { files } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { storeSwitch } from "../../match_analysis/services/access.service";
import { failBatchJob, jobSwitches } from "../../match_analysis/services/batch-runner.service";
import { deadlineFor } from "../../match_analysis/functions/batch-plan.function";
import { VideoBlurRow, type VideoBlur } from "../functions/blur-entities.function";
import { registerBlurForGpu } from "./blur-hold.service";
import {
  BLUR_UNAVAILABLE,
  BLUR_VERSION,
  blurExpiry,
  blurReady,
  blurWorkerSpec,
  CURRENT_BLUR_PARAMS_SHA256,
  HELD_SPEC_MISSING,
  heldSpecOverdue,
  heldSpecRecorded,
  parseBlurResult,
  reusableBlur,
} from "../functions/blur-rules.function";
import {
  cloudRunRuntime,
  cloudRunSelection,
} from "../../cloudrun/services/cloudrun-config.service";
import { CloudRunJobRunner } from "../../cloudrun/services/cloudrun-runner.service";
import { VideoJobRow, type VideoJob } from "../../../database/entities/entities";
import type { KindInput } from "../../kind/services/kind-input.service";
import { SWITCHED_OFF } from "../../video_analysis/functions/kill-switch-rules.function";
import { submitCloudRunKindJob } from "../../kind/services/kind-jobs.service";
import { inTenant } from "../../match_analysis/services/pipeline.service";
import {
  CLOUDRUN_GPU,
  US_FALLBACK_FLAG,
} from "../../match_analysis/functions/runner-choice.function";

/*
 * The flow (every step re-checked on the server):
 *
 *   GPU work asked   a GPU job ("cloudrun-gpu") of any kind is created with `blur_id` set by
 *                    `blurForGpu`: a blur of the same file, version and parameters that is still
 *                    running, or succeeded with its copy usable for the GPU job's whole queue
 *                    allowance; else a new blur row and a `blur` job on the Doha CPU job (no
 *                    Doha job wired: the GPU work is refused before anything is created). While
 *                    the blur is not done, the GPU job is HELD: `queued`, no execution, no
 *                    deadline (the poll still ends it a day after it was created).
 *   blur runs        the Doha CPU job reads the original (`raw/`, the CPU job's own read URL) and
 *                    writes `blurred.mp4` and its result to its own `derived/` outputs.
 *   blur loads       the result must say the version and parameter hash the job was started with
 *                    (blur-rules.ts `parseBlurResult`); the blur succeeds with the attempt whose
 *                    output is the copy, and expires 20 hours later. Its held GPU jobs are run.
 *   blur fails       its held GPU jobs fail `blur_unavailable` (their allowance given back).
 *   GPU start        batch-runner.ts refuses unless `gpuBlurRefusal` passes, and serves only a
 *                    signed GET of the copy (files `videoJobDerivedInputUrl`).
 *   expiry           the poll removes an expired copy (and the 2-day lifecycle on `derived/` would).
 */

type Caller = AuthData & { tenantID: string };

export const BLUR_JOB_UNAVAILABLE =
  "GPU video work needs the Doha blur job first (ADR 0073), and this environment has none yet";

/** The blur this file's GPU work waits on: one that can be reused, or a new blur job for it. */
export async function blurForGpu(
  a: Caller,
  source: KindInput,
  footageS: number | null,
): Promise<VideoBlur> {
  const now = new Date();
  const known = await inTenant(a.tenantID, (em) =>
    em.find(
      VideoBlurRow,
      { fileId: source.fileId, blurVersion: BLUR_VERSION, deletedAt: null },
      { orderBy: { createdAt: "desc" }, limit: 5 },
    ),
  );
  const reuse = known.find((b) => reusableBlur(b, source.fileId, now));
  if (reuse) return reuse;
  // The blur always runs on the Doha CPU job, whatever any flag says: it is the step that makes
  // the GPU job's input, so it never leaves Doha.
  const rt = cloudRunRuntime();
  if (!rt) throw APIError.failedPrecondition(BLUR_JOB_UNAVAILABLE);
  const blurId = newPublicId("videoBlur");
  await inTenant(a.tenantID, async (em) => {
    em.create(VideoBlurRow, {
      id: blurId,
      tenantId: a.tenantID,
      ownerId: source.ownerId,
      fileId: source.fileId,
      blurVersion: BLUR_VERSION,
      paramsSha256: CURRENT_BLUR_PARAMS_SHA256,
      status: "queued",
      createdBy: a.userID ?? null,
      createdAt: now,
    });
    await em.flush();
  });
  let jobId: string;
  try {
    jobId = await submitCloudRunKindJob(
      a,
      {
        kind: "blur",
        ownerId: blurId,
        // A match's blur keeps the match: cancelling or deleting the match reaches its blur job.
        matchId: source.ownerId.startsWith("vmt_") ? source.ownerId : null,
        footageS,
        workerSpec: blurWorkerSpec(),
      },
      rt,
    );
  } catch (e) {
    await inTenant(a.tenantID, (em) =>
      em.nativeUpdate(
        VideoBlurRow,
        { id: blurId },
        { status: "failed", errorCode: "runner_failed", finishedAt: new Date() },
      ),
    );
    throw e;
  }
  return inTenant(a.tenantID, async (em) => {
    const b = await em.findOneOrFail(VideoBlurRow, { id: blurId });
    b.jobId = jobId;
    await em.flush();
    return b;
  });
}

/**
 * A blur job's result: the blur succeeds with the copy's attempt and expiry, then its held GPU
 * jobs run. A refusal code (the blur job then fails, and its held GPU jobs with it), or null once
 * loaded. Idempotent: a blur already succeeded only releases what is still held.
 */
export async function loadBlurResult(
  tenantId: string,
  job: VideoJob,
  result: Record<string, unknown>,
): Promise<string | null> {
  const started = job.workerSpec?.blur;
  if (
    !started ||
    typeof started !== "object" ||
    !("version" in started) ||
    !("paramsSha256" in started) ||
    typeof started.version !== "string" ||
    typeof started.paramsSha256 !== "string"
  )
    return "invalid_result";
  const outcome = parseBlurResult(result, {
    version: started.version,
    paramsSha256: started.paramsSha256,
  });
  if (!outcome) return "invalid_result";
  const blurId = await inTenant(tenantId, async (em) => {
    const b = await em.findOne(VideoBlurRow, { id: job.ownerId ?? "" });
    if (!b || b.deletedAt) return null;
    if (b.status !== "succeeded") {
      const now = new Date();
      b.status = "succeeded";
      b.jobId = job.id;
      b.jobAttempt = job.attempts;
      b.sizeBytes = outcome.sizeBytes;
      b.sha256 = outcome.sha256;
      b.durationMs = outcome.durationMs;
      b.regionsBlurred = outcome.regionsBlurred;
      b.errorCode = null;
      b.finishedAt = now;
      b.expiresAt = blurExpiry(now);
      await em.flush();
    }
    return String(b.id);
  });
  if (!blurId) return "invalid_result";
  // The copy is ready: run the GPU jobs held on it (the poll retries whatever fails here).
  await settleHeldGpuJobs(tenantId).catch((e) =>
    warn("video: held gpu jobs not released yet", {
      job: job.id,
      error: e instanceof Error ? e.message.slice(0, 120) : "unknown",
    }),
  );
  return null;
}

/** A blur job failed, timed out or was cancelled: the blur fails, and its held GPU jobs with it. */
export async function failBlur(tenantId: string, job: VideoJob, code: string): Promise<void> {
  await inTenant(tenantId, (em) =>
    em.nativeUpdate(
      VideoBlurRow,
      { id: job.ownerId ?? "", status: { $in: ["queued", "running"] } },
      { status: "failed", errorCode: code.slice(0, 64), finishedAt: new Date() },
    ),
  );
  await settleHeldGpuJobs(tenantId);
}

/**
 * Every held GPU job of one academy against its blur: a ready copy runs the job (claimed once, by
 * setting its deadline, so the worker's `complete` and the poll can't both run it); a failed,
 * removed or vanished blur fails it `blur_unavailable`; a blur still running leaves it held. A job
 * whose worker spec is not stored yet (pipeline.ts `recordHeld` runs just after the row is made)
 * is left held whatever its blur says: it is never run on a missing spec, and the next call (the
 * poll every 10 minutes) comes back to it; still without one after an hour it is failed
 * `held_spec_missing` and its videos given back (blur-rules.ts `heldSpecOverdue`). Before a run
 * the kill switches are read again (kill-switch-rules.ts): the academy's, the signed assessment
 * and the GPU transfer assessment; off fails the job `switched_off`, unreadable leaves it held.
 * Returns how many jobs were run or failed.
 */
export async function settleHeldGpuJobs(tenantId: string, now = new Date()): Promise<number> {
  const held = await inTenant(tenantId, (em) =>
    em.find(VideoJobRow, {
      runner: CLOUDRUN_GPU,
      status: "queued",
      externalId: null,
      deadlineAt: null,
      blurId: { $ne: null },
    }),
  );
  if (!held.length) return 0;
  const blurIds = [...new Set(held.map((j) => String(j.blurId)))];
  const blurs = new Map(
    (await inTenant(tenantId, (em) => em.find(VideoBlurRow, { id: { $in: blurIds } }))).map((b) => [
      String(b.id),
      b,
    ]),
  );
  let gpu: CloudRunJobRunner | null | undefined;
  let settled = 0;
  for (const j of held) {
    // The held-job race: the spec is stored right after the row; until then, never released.
    if (!heldSpecRecorded(j)) {
      // A spec that never came (its request died half way): failed, its videos given back.
      if (heldSpecOverdue(j, now)) {
        await failBatchJob(tenantId, j.id, HELD_SPEC_MISSING);
        settled++;
      }
      continue;
    }
    const b = blurs.get(String(j.blurId));
    if (b && !b.deletedAt && (b.status === "queued" || b.status === "running")) continue;
    if (!b || b.deletedAt || !blurReady(b)) {
      await failBatchJob(tenantId, j.id, BLUR_UNAVAILABLE);
      settled++;
      continue;
    }
    // Switched off since it was held (the academy, the assessment, the GPU transfer): never run.
    const off = await jobSwitches(tenantId, j);
    if (off === "unknown") continue;
    if (off) {
      await failBatchJob(tenantId, j.id, SWITCHED_OFF, "cancelled");
      settled++;
      continue;
    }
    // Claim the run: only the caller that sets the deadline runs the execution (the spec, once
    // stored, is never cleared while the job is open, so the check above still holds here).
    const won = await inTenant(tenantId, (em) =>
      em.nativeUpdate(
        VideoJobRow,
        { id: j.id, status: "queued", externalId: null, deadlineAt: null },
        { deadlineAt: deadlineFor(now, j.footageSeconds || null) },
      ),
    );
    if (won !== 1) continue;
    if (gpu === undefined) {
      const sel = cloudRunSelection(CLOUDRUN_GPU, await storeSwitch(US_FALLBACK_FLAG));
      gpu = sel.primary ? new CloudRunJobRunner(sel.primary, sel.fallback) : null;
    }
    try {
      if (!gpu) throw new Error("no gpu job in this environment");
      const r = await gpu.runKind({
        jobId: j.id,
        tenantId,
        durationS: j.footageSeconds || null,
      });
      await inTenant(tenantId, (em) =>
        em.nativeUpdate(VideoJobRow, { id: j.id }, { externalId: r.externalId }),
      );
    } catch (e) {
      warn("video: held gpu job could not be run", {
        job: j.id,
        error: e instanceof Error ? e.message.slice(0, 120) : "unknown",
      });
      await failBatchJob(tenantId, j.id, "runner_failed");
    }
    settled++;
  }
  return settled;
}

/**
 * Remove expired blurred copies (and every output of their blur jobs), then mark them deleted:
 * a GPU job can never start on them again. Returns how many copies went.
 */
export async function sweepBlurs(tenantId: string, now = new Date()): Promise<number> {
  const due = await inTenant(tenantId, (em) =>
    em.find(VideoBlurRow, { deletedAt: null, expiresAt: { $lte: now } }, { limit: 200 }),
  );
  let removed = 0;
  for (const b of due) {
    if (b.jobId) await files.removeVideoJobOutputs({ tenantId, jobId: String(b.jobId) });
    await inTenant(tenantId, (em) =>
      em.nativeUpdate(VideoBlurRow, { id: b.id }, { deletedAt: now }),
    );
    removed++;
  }
  return removed;
}

/**
 * The blurs of one owner (a match, a trial session, a skills attempt) are going with it: every
 * copy is removed now and the rows deleted (their open blur jobs are cancelled by the owner's own
 * cancel path). Returns how many blurs went.
 */
export async function purgeBlursOf(tenantId: string, ownerId: string): Promise<number> {
  const blurs = await inTenant(tenantId, (em) => em.find(VideoBlurRow, { ownerId }));
  for (const b of blurs)
    if (b.jobId) await files.removeVideoJobOutputs({ tenantId, jobId: String(b.jobId) });
  if (blurs.length) await inTenant(tenantId, (em) => em.nativeDelete(VideoBlurRow, { ownerId }));
  return blurs.length;
}

// Registered once, when the service loads this module (kind-loaders.ts imports it, and the worker
// endpoint imports that): the match pipeline and the kind jobs reach the blur pass through the
// registry only (blur-hold.ts), so no import cycle.
registerBlurForGpu(blurForGpu);
