// Academorix file contract:
// Purpose: the tracking work of the Vision data platform (ADR 0080 decisions 2, 3, 4 and 10): the step that submits an owed rewrite or a wanted recompute of a match's tracking file on the Doha CPU job (or deletes the file, fail closed), the loader of their results, the fake path from the shared results, and the after-steps of an analysis, an approval and a consent withdrawal.
// Boundary: tenant from our rows; jobs are submitted as the coach who started the match's analysis (a server-built caller); results are kept only for tracks we may still report; a withdrawal's erasure runs whatever the flag says.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

import { newPublicId } from "@academorix/db";
import {
  parseVideoTrackingResult,
  sportVideo,
  VIDEO_FAKE_TRACKING_RESULT_V1,
  videoDetectedConfidence,
  type VideoTrackingResultV1,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";
import { files } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { dataPlatformOn } from "../../match_analysis/services/access.service";
import {
  purgeMatchAggregates,
  refreshMatchAggregates,
  refreshMatchesAggregates,
} from "./aggregates";
import { starterCaller } from "../../match_analysis/services/batch-runner.service";
import { cloudRunRuntime } from "../../cloudrun/services/cloudrun-config.service";
import {
  VideoEventRow,
  VideoJobRow,
  VideoMatchRow,
  VideoTrackIdentityRow,
  type VideoJob,
  type VideoMatch,
} from "../../../database/entities/entities";
import { submitCloudRunKindJob } from "../../kind/services/kind-jobs.service";
import { VideoMatchPeriodRow, VideoPeriodMetricRow } from "./match-data-entities";
import { inTenant, latestJob } from "../../match_analysis/services/pipeline.service";
import {
  VideoNetworkMetricRow,
  VideoPassEdgeRow,
  VideoTogetherEdgeRow,
  VideoTrackingStoreRow,
  VideoWindowMetricRow,
  type VideoTrackingStore,
} from "./platform-entities";
import { reindexMatch } from "./search";
import { registerTrackingAfterResult, registerTrackingTick, trackingTick } from "./tracking-hold";
import {
  afterRewrite,
  approvalDrops,
  keepTracksFor,
  keptRecompute,
  MAX_RECOMPUTE_ATTEMPTS,
  recomputeSpec,
  rewriteRefusal,
  rewriteSpec,
  rewriteStep,
  specIds,
  specOp,
  TRACKING_OUTPUT_NAME,
} from "./tracking-rules";
import {
  deleteTrackingFile,
  markTrackingDrops,
  storeOf,
  trackingCaller,
  VIDEO_TRACKING_PURPOSE,
} from "./tracking-store";

type Caller = AuthData & { tenantID: string };
type Em = EntityManager;

const OPEN = ["queued", "running"];

async function jobOpen(em: Em, jobId: string | null | undefined): Promise<boolean> {
  if (!jobId) return false;
  const j = await em.findOne(VideoJobRow, { id: jobId });
  return j !== null && OPEN.includes(j.status);
}

/** Our side's tracks of a match with their links, as the rules read them. */
async function trackFacts(em: Em, matchId: string) {
  const rows = await em.find(VideoTrackIdentityRow, { matchId });
  return rows.map((t) => ({
    trackId: t.trackId,
    teamSide: t.teamSide,
    athleteId: t.athleteId ? String(t.athleteId) : null,
  }));
}

/** The tracks a recompute may report now. */
async function keepNow(em: Em, m: VideoMatch, drop: readonly string[]): Promise<string[]> {
  return keepTracksFor(
    await trackFacts(em, String(m.id)),
    m.teamSide,
    m.status === "approved",
    drop,
  );
}

async function recomputeInput(em: Em, m: VideoMatch, s: VideoTrackingStore) {
  const periods = await em.find(
    VideoMatchPeriodRow,
    { matchId: m.id },
    { orderBy: { idx: "asc" } },
  );
  const events = await em.find(
    VideoEventRow,
    { matchId: m.id, removedAt: null },
    { orderBy: { tMs: "asc" } },
  );
  const cfg = sportVideo(m.sportKey);
  return {
    keep: await keepNow(em, m, s.dropTracks),
    drop: [...s.dropTracks],
    periods: periods.map((p) => ({ index: p.idx, startMs: p.startMs, endMs: p.endMs })),
    events: events.map((e) => ({
      kind: e.kind,
      tMs: e.tMs,
      trackId: e.trackId ?? null,
      receiverTrackId: e.receiverTrackId ?? null,
      outcome: e.outcome ?? null,
    })),
    speeds: {
      highSpeedMps: cfg.highSpeedMps,
      sprintMps: cfg.sprintMps,
      sprintMinS: cfg.sprintMinS,
      involvementRadiusM: cfg.involvementRadiusM,
    },
  };
}

/** Submit one tracking job on the Doha CPU job, as the coach who started the match's analysis. */
async function submit(
  tenantId: string,
  s: VideoTrackingStore,
  workerSpec: (jobId: string) => Record<string, unknown>,
): Promise<string> {
  const rt = cloudRunRuntime();
  if (!rt) throw new Error("no Doha CPU job in this environment");
  const source = await inTenant(tenantId, (em) => em.findOne(VideoJobRow, { id: s.sourceJobId }));
  const a: Caller = source ? starterCaller(tenantId, source) : trackingCaller(tenantId);
  // The job id is not known before the row exists: the spec names it as the store, and the worker
  // reads the job id from its own environment.
  return submitCloudRunKindJob(
    a,
    {
      kind: "tracking",
      ownerId: String(s.id),
      matchId: String(s.matchId),
      footageS: null,
      workerSpec: workerSpec(String(s.id)),
    },
    rt,
  );
}

/**
 * Move one match's tracking file on (the tick): a rewrite owed is submitted, waited for, or — past
 * its 24 hours, after three failures, with no Doha job or with the flag off — the whole file is
 * deleted (fail closed); a wanted recompute is submitted once nothing must leave the file.
 */
export async function tickTrackingStore(tenantId: string, matchId: string): Promise<void> {
  const now = new Date();
  const state = await inTenant(tenantId, async (em) => {
    const s = await storeOf(em, matchId);
    if (!s || s.state === "deleted") return null;
    return {
      s,
      rewriteOpen: await jobOpen(em, s.rewriteJobId ? String(s.rewriteJobId) : null),
      recomputeOpen: await jobOpen(em, s.recomputeJobId ? String(s.recomputeJobId) : null),
    };
  });
  if (!state) return;
  const { s } = state;
  const flagOn = await dataPlatformOn(trackingCaller(tenantId));
  if (s.expiresAt.getTime() <= now.getTime()) {
    await deleteTrackingFile(tenantId, matchId, "retention");
    return;
  }
  if (s.state === "rewrite_pending") {
    const step = flagOn
      ? rewriteStep({
          dueAt: s.rewriteDueAt ?? null,
          now,
          attempts: s.rewriteAttempts,
          open: state.rewriteOpen,
          runnerAvailable: cloudRunRuntime() !== null,
        })
      : "delete_flag_off";
    if (step === "wait") return;
    if (step === "submit") {
      const drop = [...s.dropTracks];
      try {
        const jobId = await submit(tenantId, s, (id) => rewriteSpec(id, drop));
        await inTenant(tenantId, (em) =>
          em.nativeUpdate(
            VideoTrackingStoreRow,
            { id: s.id },
            { rewriteJobId: jobId, updatedAt: now },
          ),
        );
      } catch (e) {
        // Not submitted (the open-job cap, the allowance, the runtime): counted, retried by the tick
        // until the deadline, then the file goes.
        warn("video: tracking rewrite not submitted yet", {
          match: matchId,
          error: e instanceof Error ? e.message.slice(0, 120) : "unknown",
        });
        await inTenant(tenantId, (em) =>
          em.nativeUpdate(
            VideoTrackingStoreRow,
            { id: s.id },
            { rewriteAttempts: Math.min(10, s.rewriteAttempts + 1), updatedAt: now },
          ),
        );
      }
      return;
    }
    const reason =
      step === "delete_overdue"
        ? "rewrite_overdue"
        : step === "delete_failed"
          ? "rewrite_failed"
          : step === "delete_flag_off"
            ? "flag_off"
            : "rewrite_unavailable";
    await deleteTrackingFile(tenantId, matchId, reason);
    return;
  }
  if (!s.recomputeWanted || state.recomputeOpen || !flagOn) return;
  if (s.recomputeAttempts >= MAX_RECOMPUTE_ATTEMPTS || cloudRunRuntime() === null) {
    await inTenant(tenantId, (em) =>
      em.nativeUpdate(
        VideoTrackingStoreRow,
        { id: s.id },
        { recomputeWanted: false, updatedAt: now },
      ),
    );
    return;
  }
  const input = await inTenant(tenantId, async (em) => {
    const m = await em.findOne(VideoMatchRow, { id: matchId });
    return m ? recomputeInput(em, m, s) : null;
  });
  if (!input) return;
  try {
    const jobId = await submit(tenantId, s, (id) => recomputeSpec(id, input));
    await inTenant(tenantId, (em) =>
      em.nativeUpdate(
        VideoTrackingStoreRow,
        { id: s.id },
        { recomputeJobId: jobId, updatedAt: now },
      ),
    );
  } catch (e) {
    warn("video: tracking recompute not submitted yet", {
      match: matchId,
      error: e instanceof Error ? e.message.slice(0, 120) : "unknown",
    });
    await inTenant(tenantId, (em) =>
      em.nativeUpdate(
        VideoTrackingStoreRow,
        { id: s.id },
        { recomputeAttempts: Math.min(10, s.recomputeAttempts + 1), updatedAt: now },
      ),
    );
  }
}

// --- storing what a recompute found -----------------------------------------------------------

type Kept = ReturnType<typeof keptRecompute>;

/**
 * Replace a match's windows, edges and network numbers (and, for the worker's recompute, the
 * numbers per period of the tracks it reported), in the caller's transaction.
 */
async function storeDerived(
  em: Em,
  tenantId: string,
  matchId: string,
  kept: Kept,
  origin: { source: "worker"; jobId: string } | { source: "sample" },
): Promise<void> {
  const jobId = origin.source === "worker" ? origin.jobId : null;
  await em.nativeDelete(VideoWindowMetricRow, { matchId });
  await em.nativeDelete(VideoPassEdgeRow, { matchId });
  await em.nativeDelete(VideoTogetherEdgeRow, { matchId });
  await em.nativeDelete(VideoNetworkMetricRow, { matchId });
  for (const w of kept.windows)
    em.create(VideoWindowMetricRow, {
      id: newPublicId("videoWindowMetric"),
      tenantId,
      matchId,
      jobId,
      trackId: w.trackId,
      startMs: w.startMs,
      metric: w.metric,
      value: w.value,
      confidence: w.confidence,
      source: origin.source,
    });
  for (const e of kept.passEdges)
    em.create(VideoPassEdgeRow, {
      id: newPublicId("videoPassEdge"),
      tenantId,
      matchId,
      jobId,
      fromTrackId: e.fromTrackId,
      toTrackId: e.toTrackId,
      period: e.period,
      passCount: e.count,
      source: origin.source,
    });
  for (const e of kept.togetherEdges)
    em.create(VideoTogetherEdgeRow, {
      id: newPublicId("videoTogetherEdge"),
      tenantId,
      matchId,
      jobId,
      aTrackId: e.aTrackId,
      bTrackId: e.bTrackId,
      period: e.period,
      seconds: e.seconds,
      source: origin.source,
    });
  for (const n of kept.network)
    em.create(VideoNetworkMetricRow, {
      id: newPublicId("videoNetworkMetric"),
      tenantId,
      matchId,
      jobId,
      trackId: n.trackId,
      period: n.period,
      metric: n.metric,
      value: n.value,
      source: origin.source,
    });
  for (const t of kept.team)
    em.create(VideoNetworkMetricRow, {
      id: newPublicId("videoNetworkMetric"),
      tenantId,
      matchId,
      jobId,
      trackId: null,
      period: t.period,
      metric: t.metric,
      value: t.value,
      source: origin.source,
    });
  if (origin.source === "worker") {
    const reported = [...new Set(kept.metrics.map((x) => x.trackId))];
    if (reported.length)
      await em.nativeDelete(VideoPeriodMetricRow, { matchId, trackId: { $in: reported } });
    for (const x of kept.metrics)
      em.create(VideoPeriodMetricRow, {
        id: newPublicId("videoPeriodMetric"),
        tenantId,
        matchId,
        jobId: origin.jobId,
        trackId: x.trackId,
        period: x.period,
        metric: x.metric,
        value: x.value,
        // A press count is a guess like the press events it counts (as at ingest).
        confidence: videoDetectedConfidence(
          x.metric === "presses" ? "press" : x.metric,
          x.confidence,
        ),
      });
  }
  await em.flush();
}

// --- the loader ----------------------------------------------------------------------------------

/**
 * A tracking job's result (kind-loaders.ts), as the coach who started the match's analysis. A
 * rewrite: checked (every dropped track named, none left), the old file removed (strict) and the new
 * one stored; a recompute: kept for the tracks we may still report. A refusal code, or null.
 */
export async function loadTrackingResult(
  tenantId: string,
  job: VideoJob,
  raw: Record<string, unknown>,
): Promise<string | null> {
  const parsed = parseVideoTrackingResult(raw);
  if (!parsed.ok) {
    warn("video: invalid tracking result", { job: job.id, error: parsed.error });
    return "invalid_result";
  }
  const result: VideoTrackingResultV1 = parsed.result;
  if (!job.matchId) return "invalid_result";
  const matchId = String(job.matchId);
  const s = await inTenant(tenantId, (em) => storeOf(em, matchId));
  // A re-analysis replaced the record, or the file is gone: nothing of this job is kept.
  if (!s || String(s.id) !== job.ownerId || s.state === "deleted") return null;
  const op = specOp(job.workerSpec);
  if (op === "rewrite") {
    const specDrop = specIds(job.workerSpec, "dropTracks");
    const refused = rewriteRefusal(result, specDrop);
    if (refused) return refused;
    if (s.state !== "rewrite_pending") return null;
    await swapRewrittenFile(tenantId, job, s, result, specDrop);
    await trackingTick(tenantId, matchId);
    return null;
  }
  if (op !== "recompute" || result.op !== "recompute") return "invalid_result";
  // The file changed while it ran (a withdrawal): nothing kept; a new recompute follows the rewrite.
  if (s.state !== "stored") return null;
  await inTenant(tenantId, async (em) => {
    const m = await em.findOneOrFail(VideoMatchRow, { id: matchId });
    const keep = new Set(await keepNow(em, m, s.dropTracks));
    const kept = keptRecompute(result, keep, specIds(job.workerSpec, "keepTracks"));
    await storeDerived(em, tenantId, matchId, kept, { source: "worker", jobId: job.id });
    await em.nativeUpdate(
      VideoTrackingStoreRow,
      { id: s.id },
      {
        recomputedAt: new Date(),
        recomputeWanted: kept.stale,
        recomputeJobId: null,
        recomputeAttempts: 0,
        trackIds: result.file.trackIds,
        rowCount: result.file.rows,
        updatedAt: new Date(),
      },
    );
    if (m.status === "approved") await refreshMatchAggregates(em, matchId);
  });
  if (await stillWanted(tenantId, matchId)) await trackingTick(tenantId, matchId);
  return null;
}

async function stillWanted(tenantId: string, matchId: string): Promise<boolean> {
  const s = await inTenant(tenantId, (em) => storeOf(em, matchId));
  return s !== null && s.recomputeWanted;
}

/** The rewrite's file replaces the old one: old removed first (strict), then the new one stored. */
async function swapRewrittenFile(
  tenantId: string,
  job: VideoJob,
  s: VideoTrackingStore,
  result: VideoTrackingResultV1,
  specDrop: readonly string[],
): Promise<void> {
  const matchId = String(s.matchId);
  if (s.fileId)
    await files.removeOwnedFiles(
      { ownerId: matchId, purpose: VIDEO_TRACKING_PURPOSE, fileIds: [String(s.fileId)] },
      { authData: trackingCaller(tenantId) },
    );
  let file: { id: string; sizeBytes: number } | null = null;
  try {
    const r = await files.storeVideoJobOutput(
      {
        jobId: job.id,
        name: TRACKING_OUTPUT_NAME,
        purpose: VIDEO_TRACKING_PURPOSE,
        ownerId: matchId,
        fileName: `tracking-${matchId}.parquet`,
        attempt: job.attempts,
      },
      { authData: starterCaller(tenantId, job) },
    );
    file = { id: r.file.id, sizeBytes: r.file.sizeBytes };
  } catch (e) {
    warn("video: rewritten tracking file not stored; the match keeps none", {
      match: matchId,
      error: e instanceof Error ? e.message.slice(0, 120) : "unknown",
    });
  }
  const now = new Date();
  await inTenant(tenantId, async (em) => {
    const row = await storeOf(em, matchId);
    if (!row) return;
    if (!file) {
      // The old file is gone and the new one is not stored: the record closes (fail closed).
      row.state = "deleted";
      row.fileId = null;
      row.dropTracks = [];
      row.rewriteDueAt = null;
      row.rewriteJobId = null;
      row.recomputeWanted = false;
      row.deletedReason = "rewrite_failed";
      row.updatedAt = now;
      await em.flush();
      return;
    }
    const next = afterRewrite(row.dropTracks, specDrop);
    row.fileId = file.id;
    row.sizeBytes = file.sizeBytes;
    row.rowCount = result.file.rows;
    row.trackIds = result.file.trackIds;
    row.state = next.state;
    row.dropTracks = next.dropTracks;
    row.rewriteJobId = null;
    row.rewriteAttempts = 0;
    row.rewriteDueAt = next.state === "rewrite_pending" ? (row.rewriteDueAt ?? null) : null;
    row.recomputeWanted = true;
    row.recomputeAttempts = 0;
    row.updatedAt = now;
    await em.flush();
  });
}

/**
 * A tracking job failed, timed out or was cancelled: counted on the record; the next tick (10 minutes,
 * never at once: a file still in the scan queue would fail again straight away) decides what follows.
 */
export async function failTrackingJob(
  tenantId: string,
  job: VideoJob,
  _code: string,
): Promise<void> {
  if (!job.matchId) return;
  const matchId = String(job.matchId);
  const op = specOp(job.workerSpec);
  await inTenant(tenantId, async (em) => {
    const s = await storeOf(em, matchId);
    if (!s || String(s.id) !== job.ownerId) return;
    if (op === "rewrite") {
      s.rewriteJobId = null;
      s.rewriteAttempts = Math.min(10, s.rewriteAttempts + 1);
    } else {
      s.recomputeJobId = null;
      s.recomputeAttempts = Math.min(10, s.recomputeAttempts + 1);
      if (s.recomputeAttempts >= MAX_RECOMPUTE_ATTEMPTS) s.recomputeWanted = false;
    }
    s.updatedAt = new Date();
    await em.flush();
  });
}

// --- the fake path --------------------------------------------------------------------------------

/**
 * A match the fake runner analysed has no tracking file: the shared fake results stand in (the
 * worker's own recompute over the fake match, for our side), kept for the tracks we may report. They
 * add windows, edges and network numbers and keep the pipeline's own numbers. False when the match was
 * not analysed by the fake runner.
 */
export async function recomputeFromSample(tenantId: string, matchId: string): Promise<boolean> {
  return inTenant(tenantId, async (em) => {
    const m = await em.findOne(VideoMatchRow, { id: matchId });
    if (!m) return false;
    const job = await latestJob(em, matchId);
    if (!job || job.runner !== "fake" || job.status !== "succeeded") return false;
    const sample = VIDEO_FAKE_TRACKING_RESULT_V1[m.teamSide === "away" ? "away" : "home"];
    const keep = new Set(await keepNow(em, m, []));
    const sampleKeep = [...new Set(sample.metrics.map((x) => x.trackId))].sort();
    const kept = keptRecompute(sample, keep, sampleKeep);
    await storeDerived(em, tenantId, matchId, kept, { source: "sample" });
    if (m.status === "approved") await refreshMatchAggregates(em, matchId);
    return true;
  });
}

// --- after an analysis, an approval, a withdrawal --------------------------------------------------

/**
 * A match's result is loaded (pipeline.ts, after its transaction): its search entries are built, and
 * a fake-runner match gets the shared windows and edges. A remote runner's file is copied by the
 * worker protocol (batch-runner.ts) and its recompute follows from there. Only with the flag on.
 */
export async function afterResultPlatform(a: Caller, matchId: string): Promise<void> {
  if (!(await dataPlatformOn(a))) return;
  await inTenant(a.tenantID, (em) => reindexMatch(em, matchId));
  await recomputeFromSample(a.tenantID, matchId);
}

/**
 * A match is approved (api.ts, after the approval's transaction): the file is marked to keep only the
 * ball and our consented players (decision 3), the aggregates and search entries are rebuilt, and the
 * rewrite (then a recompute) or the fake path follows. Only with the flag on.
 */
export async function afterApprovedPlatform(a: Caller, matchId: string): Promise<void> {
  if (!(await dataPlatformOn(a))) return;
  const hasStore = await inTenant(a.tenantID, async (em) => {
    const m = await em.findOne(VideoMatchRow, { id: matchId });
    if (!m) return false;
    const s = await storeOf(em, matchId);
    if (s && s.state !== "deleted") {
      const linkedOurs = (await trackFacts(em, matchId))
        .filter((t) => t.teamSide === m.teamSide && t.athleteId !== null)
        .map((t) => t.trackId);
      await markTrackingDrops(em, matchId, approvalDrops(s.trackIds, linkedOurs));
    }
    await refreshMatchAggregates(em, matchId);
    await reindexMatch(em, matchId);
    return s !== null && s.state !== "deleted";
  });
  if (hasStore) await trackingTick(a.tenantID, matchId);
  else await recomputeFromSample(a.tenantID, matchId);
}

/** The matches an athlete appears in on the platform (before the unlink clears the links). */
export async function platformMatchesOf(tenantId: string, athleteId: string): Promise<string[]> {
  return inTenant(tenantId, async (em) => {
    const linked = await em.find(VideoTrackIdentityRow, {
      $or: [{ athleteId }, { suggestedAthleteId: athleteId }],
    });
    return [...new Set(linked.map((t) => String(t.matchId)))];
  });
}

/**
 * After a consent withdrawal's unlink (internal.ts): the team and season rows of every affected match
 * are rebuilt without the athlete, the search entries are rebuilt (the athlete's are already gone),
 * and each file's rewrite starts (or the file is deleted, fail closed). Runs whatever the flag says:
 * data kept while it was on must still go.
 */
export async function eraseAthleteFromPlatform(
  tenantId: string,
  matchIds: readonly string[],
): Promise<void> {
  if (!matchIds.length) return;
  // With the flag on, the rows are rebuilt without the athlete; with it off nothing new is written:
  // the affected matches' team and season rows (sums that counted the athlete) are deleted instead.
  const on = await dataPlatformOn(trackingCaller(tenantId));
  await inTenant(tenantId, async (em) => {
    if (on) {
      await refreshMatchesAggregates(em, matchIds);
      for (const id of new Set(matchIds)) await reindexMatch(em, id);
    } else for (const id of new Set(matchIds)) await purgeMatchAggregates(em, id);
  });
  for (const id of new Set(matchIds)) await trackingTick(tenantId, id);
}

/** A coach asks for a recompute (a new metric for a past match): the worker's, or the fake path. */
export async function requestRecompute(
  a: Caller,
  m: VideoMatch,
): Promise<"worker" | "sample" | "needs_pipeline" | "rewrite_pending"> {
  const matchId = String(m.id);
  const s = await inTenant(a.tenantID, (em) => storeOf(em, matchId));
  if (s && s.state === "rewrite_pending") return "rewrite_pending";
  if (s && s.state === "stored") {
    await inTenant(a.tenantID, (em) =>
      em.nativeUpdate(
        VideoTrackingStoreRow,
        { id: s.id },
        { recomputeWanted: true, recomputeAttempts: 0, updatedAt: new Date() },
      ),
    );
    await trackingTick(a.tenantID, matchId);
    return "worker";
  }
  return (await recomputeFromSample(a.tenantID, matchId)) ? "sample" : "needs_pipeline";
}

// Registered once, when the service loads this module (kind-loaders.ts imports it).
registerTrackingTick(tickTrackingStore);
registerTrackingAfterResult(afterResultPlatform);
