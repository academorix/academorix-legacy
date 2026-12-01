// Academorix file contract:
// Purpose: a match's tracking file record (ADR 0080 decisions 1, 3 and 10): copying the file a match job wrote into its slot, the one file a tracking job may read, marking tracks that must leave it, deleting it (retention, deletion, fail closed), and forgetting a track or an athlete across the platform's tables.
// Boundary: our own rows and the files service only (the tenant from our rows or the caller, never from the worker); no job is submitted here (tracking-jobs.ts does, through tracking-hold.ts).
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

import { newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";
import { files } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { recordSystemAudit } from "./audit-publish.function";
import {
  VideoMatchRow,
  VideoTrackIdentityRow,
  type VideoJob,
} from "../../../database/entities/entities";
import {
  VideoNetworkMetricRow,
  VideoPassEdgeRow,
  VideoPlayerAggregateRow,
  VideoPlayerWindowAggregateRow,
  VideoSearchEntryRow,
  VideoSeasonAggregateRow,
  VideoTogetherEdgeRow,
  VideoTrackingStoreRow,
  VideoWindowMetricRow,
  type VideoTrackingStore,
} from "./platform-entities";
import { getOrm } from "../../../database/orm";
import {
  asksTrackingFile,
  BALL,
  REWRITE_GRACE_MS,
  sortedIds,
  TRACKING_FALLBACK_RETENTION_MS,
  specOp,
  TRACKING_OUTPUT_NAME,
  withDrops,
  type TrackingDeletedReason,
} from "./tracking-rules";

type Caller = AuthData & { tenantID: string };
type Em = EntityManager;

/** One academy's transaction (the pipeline's helper, here without importing the pipeline). */
const inTenant = async <T>(tenantId: string, fn: (em: Em) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

/** The files service's slot of a match's tracking file. */
export const VIDEO_TRACKING_PURPOSE = "video_tracking";

/** A server-built caller for the files service (no grants, no person; tenant from our rows). */
export const trackingCaller = (tenantId: string): Caller => ({
  ...authAs({ tenantID: tenantId, name: "Video analysis (tracking)" }),
  tenantID: tenantId,
});

/** The tracking record of a match, or null. */
export const storeOf = (em: Em, matchId: string): Promise<VideoTrackingStore | null> =>
  em.findOne(VideoTrackingStoreRow, { matchId });

/**
 * A match job that asked for the tracking file has finished and its result is loaded: copy
 * `tracking.parquet` from the job's outputs into the match's slot, as the person who started the job,
 * before the outputs go. A re-analysis replaces the file (the old one removed). A job that wrote no
 * file leaves the match without one (a recompute is then refused). Best effort: true when stored.
 */
export async function adoptTrackingFile(a: Caller, job: VideoJob): Promise<boolean> {
  if (job.kind !== "match" || !job.matchId || !asksTrackingFile(job.workerSpec)) return false;
  const matchId = String(job.matchId);
  const m = await inTenant(a.tenantID, (em) => em.findOne(VideoMatchRow, { id: job.matchId }));
  if (!m) return false;
  let stored: { id: string; sizeBytes: number };
  try {
    const { file } = await files.storeVideoJobOutput(
      {
        jobId: job.id,
        name: TRACKING_OUTPUT_NAME,
        purpose: VIDEO_TRACKING_PURPOSE,
        ownerId: matchId,
        fileName: `tracking-${matchId}.parquet`,
        attempt: job.attempts,
      },
      { authData: a },
    );
    stored = { id: file.id, sizeBytes: file.sizeBytes };
  } catch (e) {
    warn("video: no tracking file kept for the match", {
      job: job.id,
      error: e instanceof Error ? e.message.slice(0, 120) : "unknown",
    });
    return false;
  }
  const now = new Date();
  const previous = await inTenant(a.tenantID, async (em) => {
    const tracks = await em.find(VideoTrackIdentityRow, { matchId: job.matchId });
    const ids = sortedIds([...tracks.map((t) => t.trackId), BALL]);
    const row = await storeOf(em, matchId);
    const expiresAt = m.retentionUntil ?? new Date(now.getTime() + TRACKING_FALLBACK_RETENTION_MS);
    const old = row?.fileId && String(row.fileId) !== stored.id ? String(row.fileId) : null;
    if (row) {
      row.fileId = stored.id;
      row.sourceJobId = job.id;
      row.state = "stored";
      row.rowCount = null;
      row.sizeBytes = stored.sizeBytes;
      row.trackIds = ids;
      row.dropTracks = [];
      row.rewriteJobId = null;
      row.rewriteAttempts = 0;
      row.rewriteDueAt = null;
      row.recomputeWanted = true;
      row.recomputeJobId = null;
      row.recomputeAttempts = 0;
      row.recomputedAt = null;
      row.expiresAt = expiresAt;
      row.deletedReason = null;
      row.updatedAt = now;
    } else
      em.create(VideoTrackingStoreRow, {
        id: newPublicId("videoTrackingStore"),
        tenantId: a.tenantID,
        matchId,
        fileId: stored.id,
        sourceJobId: job.id,
        state: "stored",
        rowCount: null,
        sizeBytes: stored.sizeBytes,
        trackIds: ids,
        dropTracks: [],
        rewriteJobId: null,
        rewriteAttempts: 0,
        rewriteDueAt: null,
        recomputeWanted: true,
        recomputeJobId: null,
        recomputeAttempts: 0,
        recomputedAt: null,
        expiresAt,
        deletedReason: null,
        createdAt: now,
        updatedAt: now,
      });
    await em.flush();
    return old;
  });
  if (previous)
    await files
      .removeOwnedFiles(
        { ownerId: matchId, purpose: VIDEO_TRACKING_PURPOSE, fileIds: [previous] },
        { authData: trackingCaller(a.tenantID) },
      )
      .catch((e) =>
        warn("video: the replaced tracking file is not removed yet", {
          match: matchId,
          error: e instanceof Error ? e.message.slice(0, 120) : "unknown",
        }),
      );
  return true;
}

/**
 * The one file a tracking job may read, from our rows: the match's tracking file, for a job of this
 * record (its owner), and only while that op may read it — a recompute while nothing must leave the
 * file, a rewrite while tracks are owed. Null otherwise (the job then fails `input_unavailable`). The
 * job id is not compared: the execution may call `start` before the tick has written it down.
 */
export async function trackingAttemptSource(
  tenantId: string,
  job: Pick<VideoJob, "kind" | "matchId" | "ownerId" | "workerSpec">,
): Promise<{ ownerId: string; fileId: string } | null> {
  if (job.kind !== "tracking" || !job.matchId) return null;
  const matchId = String(job.matchId);
  const s = await inTenant(tenantId, (em) => storeOf(em, matchId));
  if (!s?.fileId || String(s.id) !== job.ownerId) return null;
  const op = specOp(job.workerSpec);
  const recompute = op === "recompute" && s.state === "stored";
  const rewrite = op === "rewrite" && s.state === "rewrite_pending";
  return recompute || rewrite ? { ownerId: matchId, fileId: String(s.fileId) } : null;
}

/**
 * Tracks that must leave the file (an approval's exclusions, a consent withdrawal), in the caller's
 * transaction: the record waits for a rewrite (read by nobody meanwhile), due within 24 hours, and a
 * new recompute is wanted after it. Tracks the file does not hold change nothing.
 */
export async function markTrackingDrops(
  em: Em,
  matchId: string,
  trackIds: readonly string[],
  now: Date = new Date(),
): Promise<boolean> {
  const s = await storeOf(em, matchId);
  if (!s || s.state === "deleted") return false;
  const held = new Set(s.trackIds);
  const add = sortedIds(trackIds).filter((t) => !held.size || held.has(t));
  const drops = withDrops(s.dropTracks, add);
  if (drops.length === s.dropTracks.length) return false;
  s.dropTracks = drops;
  s.state = "rewrite_pending";
  // The earliest promise stands: a later withdrawal never extends an earlier one's deadline.
  s.rewriteDueAt = s.rewriteDueAt ?? new Date(now.getTime() + REWRITE_GRACE_MS);
  s.rewriteAttempts = 0;
  s.recomputeWanted = true;
  s.recomputeAttempts = 0;
  s.updatedAt = now;
  await em.flush();
  return true;
}

/**
 * Delete a match's tracking file and close its record (retention, the match deleted, a rewrite that
 * could not finish, the flag off). The file is removed first (strict removal: a failure throws and the
 * record stays as it was, so the caller retries). Idempotent: true when a file was removed.
 */
export async function deleteTrackingFile(
  tenantId: string,
  matchId: string,
  reason: TrackingDeletedReason,
): Promise<boolean> {
  const s = await inTenant(tenantId, (em) => storeOf(em, matchId));
  if (!s || s.state === "deleted") return false;
  if (s.fileId)
    await files.removeOwnedFiles(
      { ownerId: matchId, purpose: VIDEO_TRACKING_PURPOSE, fileIds: [String(s.fileId)] },
      { authData: trackingCaller(tenantId) },
    );
  await inTenant(tenantId, async (em) => {
    const row = await storeOf(em, matchId);
    if (!row) return;
    row.state = "deleted";
    row.fileId = null;
    row.dropTracks = [];
    row.rewriteDueAt = null;
    row.rewriteJobId = null;
    row.recomputeWanted = false;
    row.recomputeJobId = null;
    row.deletedReason = reason;
    row.updatedAt = new Date();
    await em.flush();
  });
  // The match id and the reason word only.
  await recordSystemAudit(tenantId, "video-analysis", {
    action: "video_match.tracking_file_deleted",
    scopePath: "",
    target: { type: "video_match", id: matchId, label: "tracking file" },
    changes: [{ field: "reason", after: reason, class: "internal" }],
    dedupeKey: `video-tracking-deleted:${String(s.id)}:${reason}`,
  }).catch((e) =>
    warn("video: tracking file deletion not audited yet", {
      match: matchId,
      error: e instanceof Error ? e.message.slice(0, 120) : "unknown",
    }),
  );
  return true;
}

/**
 * A track no one may measure or name any more (excluded at approval, or its athlete's consent
 * withdrawn), in the caller's transaction (pipeline.ts `forgetTracks`): its windows, edges, network
 * numbers and search entries are deleted, the team's network numbers (which counted it) go until the
 * next recompute, and the tracking file is marked to be rewritten without it.
 */
export async function forgetPlatformTracks(
  em: Em,
  matchId: string,
  trackIds: readonly string[],
): Promise<void> {
  if (!trackIds.length) return;
  const ids = [...trackIds];
  await em.nativeDelete(VideoWindowMetricRow, { matchId, trackId: { $in: ids } });
  await em.nativeDelete(VideoPassEdgeRow, {
    matchId,
    $or: [{ fromTrackId: { $in: ids } }, { toTrackId: { $in: ids } }],
  });
  await em.nativeDelete(VideoTogetherEdgeRow, {
    matchId,
    $or: [{ aTrackId: { $in: ids } }, { bTrackId: { $in: ids } }],
  });
  await em.nativeDelete(VideoNetworkMetricRow, {
    matchId,
    $or: [{ trackId: { $in: ids } }, { trackId: null }],
  });
  await em.nativeDelete(VideoSearchEntryRow, { matchId, trackId: { $in: ids } });
  await markTrackingDrops(em, matchId, ids);
}

/**
 * An athlete's consent withdrawn, in the unlink's transaction: every aggregate row and search entry
 * that names them goes at once (team and season rows are rebuilt after, aggregates.ts).
 */
export async function forgetPlatformAthlete(em: Em, athleteId: string): Promise<void> {
  await em.nativeDelete(VideoPlayerAggregateRow, { athleteId });
  await em.nativeDelete(VideoPlayerWindowAggregateRow, { athleteId });
  await em.nativeDelete(VideoSeasonAggregateRow, { athleteId });
  await em.nativeDelete(VideoSearchEntryRow, { athleteId });
}
