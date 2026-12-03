import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import {
  checkVideoCalibration,
  confirmedGoalSaveMetrics,
  sportVideo,
  VIDEO_COACH_CONFIRMED_KINDS,
  VIDEO_METRIC_OF_CONFIRMED_KIND,
  VIDEO_PLAYER_STATS_METRICS,
  videoConfident,
  videoLandmarks,
  videoVenueKey,
  videoSeasonKey,
} from "@academorix/domain";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { development, facilities, files } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotencyActor, idempotent } from "#lib/idempotency";
import {
  calibrationOn,
  coachedFixture,
  consentedAthletes,
  familyAthletes,
  playerStatsOn,
  requireVideoOn,
  runnerChoice,
  NOT_FOUND,
} from "../services/access.service";
import { allowanceFor } from "../services/allowance.service";
import { recordAudit } from "../../video_analysis/functions/audit-publish.function";
import { REMOTE_RUNNERS } from "../functions/batch-plan.function";
import { cancelOpenBatchJobs, purgeMatchJobOutputs } from "../services/batch-runner.service";
import { purgeBlursOf } from "../../blur/services/blur.service";
import { idempotencyStore } from "../../../infra/cache";
import { signedUploadStart } from "../services/upload-parts.service";
import {
  VideoEventRow,
  VideoJobRow,
  VideoMatchRow,
  VideoPlayerMetricRow,
  VideoTrackIdentityRow,
  VideoVenueCalibrationRow,
} from "../../../database/entities/entities";
import {
  afterMatchApproved,
  removeMatchHighlights,
} from "../../highlights/services/highlights.service";
import { rebuildSeason } from "../../video_analysis/functions/aggregates";
import { afterApprovedPlatform } from "../../video_analysis/functions/tracking-jobs";
import { deleteTrackingFile } from "../../video_analysis/functions/tracking-store";
import { removeMatchNote } from "../../video_analysis/functions/match-note-files";
import { getOrm } from "../../../database/orm";
import {
  excludeUnlinked,
  identitiesWire,
  linkTrack,
  matchResultFacts,
  matchSample,
  matchWire,
  metricWire,
  queueWaitingJob,
  RAW_RETENTION_MS,
  startWorkflow,
} from "../services/pipeline.service";
import { matchWaitsForCapacity, runnerFor } from "../services/runner.service";
import { WAITING_RUNNER } from "../../cloudrun/functions/worker-target.function";
import { choiceGates } from "../functions/runner-choice.function";
import { mayLeaveVideoAnalysis } from "../../sample/functions/sample-result.function";
import { cameraIdOf, copyUnderWay } from "../../video_analysis/functions/session-video";
import { sharedByNames } from "../services/shared-by.service";
import type {
  VideoCalibrationPointWire,
  VideoCalibrationWire,
  VideoIdentitiesWire,
  VideoIdentityWire,
  VideoMatchWire,
  VideoSummaryWire,
  VideoUploadStartWire,
} from "../../video_analysis/functions/wire.function";

/*
 * Video analysis endpoints (phase 5a, ADR 0041). All behind `video.analysis` (off: not_found,
 * nothing starts). Coach endpoints answer only the coach of the fixture's team (competition's
 * answer, as the caller); families read approved, confident numbers of their own child (an adult
 * athlete: their own) through `videoSummary`. Tenant and scope come from the session.
 */

export type Caller = ReturnType<typeof tenantCaller>;

/** A player-stats metric (minutes, involvements): hidden while `video.analysis.playerStats` is off. */
const isStatsMetric = (metric: string) => VIDEO_PLAYER_STATS_METRICS.includes(metric as never);

/** The audit scope: the caller's own grant path (the team's path is competition's). */
export const scopeOf = (a: Caller) => a.grantedPaths[0] ?? "";

export async function caller(): Promise<Caller> {
  const a = tenantCaller();
  await requireVideoOn(a);
  return a;
}

/** The match, when the caller coaches its fixture's team (else not_found). */
export async function coachedMatch(a: Caller, id: string) {
  if (!id || !id.startsWith("vmt_")) throw APIError.notFound(NOT_FOUND);
  fromPublicId("videoMatch", id);
  const m = await withTenant(await getOrm(), a, (em) =>
    em.findOne(VideoMatchRow, { id: id as never }),
  );
  if (!m) throw APIError.notFound(NOT_FOUND);
  const fixture = await coachedFixture(a, m.fixtureId);
  if (fixture.teamId !== m.teamId) throw APIError.notFound(NOT_FOUND);
  return { m, fixture };
}

const view = async (a: Caller, id: string) =>
  withTenant(await getOrm(), a, async (em) =>
    matchWire(em, await em.findOneOrFail(VideoMatchRow, { id: id as never })),
  );

export const once = <T>(a: Caller, op: string, key: string, fn: () => Promise<T>) =>
  idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key }, fn);

/** A coach starts the analysis of one fixture for their team (one per fixture and team). */
export const createVideoMatch = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/video/matches" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    fixtureId: string;
  }): Promise<VideoMatchWire> =>
    guard(async () => {
      const a = await caller();
      fromPublicId("fixture", req.fixtureId);
      const f = await coachedFixture(a, req.fixtureId);
      return once(a, "createVideoMatch", req.idempotencyKey, async () => {
        const id = await withTenant(await getOrm(), a, async (em) => {
          const prior = await em.findOne(VideoMatchRow, {
            fixtureId: f.fixtureId as never,
            teamId: f.teamId as never,
          });
          if (prior) return prior.id;
          await em.execute(
            "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
            [fromPublicId("tenant", a.tenantID)],
          );
          const m = em.create(VideoMatchRow, {
            id: newPublicId("videoMatch"),
            tenantId: a.tenantID as never,
            fixtureId: f.fixtureId as never,
            teamId: f.teamId as never,
            sportKey: f.sportKey,
            teamSide: f.teamSide,
            startsAt: new Date(f.startsAt),
            status: "awaiting_upload",
            videoState: "none",
            fileId: null,
            objectKey: null,
            durationS: null,
            pitchLengthM: null,
            pitchWidthM: null,
            uploadedAt: null,
            retentionUntil: null,
            createdBy: a.userID as never,
            createdAt: new Date(),
            approvedBy: null,
            approvedAt: null,
          });
          await em.flush();
          await recordAudit(a, a.tenantID, {
            action: "video_match.created",
            scopePath: scopeOf(a),
            target: { type: "video_match", id: m.id, label: "match video" },
            changes: [{ field: "fixtureId", after: f.fixtureId, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          return m.id;
        });
        return view(a, id);
      });
    }),
);

/** The coach's matches for a fixture (none or one per team they coach). */
export const videoMatches = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/video/matches" },
  async (req: { fixtureId: Query<string> }): Promise<{ matches: VideoMatchWire[] }> =>
    guard(async () => {
      const a = await caller();
      fromPublicId("fixture", req.fixtureId);
      const f = await coachedFixture(a, req.fixtureId);
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(VideoMatchRow, {
          fixtureId: f.fixtureId as never,
          teamId: f.teamId as never,
        });
        return { matches: await Promise.all(rows.map((m) => matchWire(em, m))) };
      });
    }),
);

export const videoMatch = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/video/matches/:id" },
  async ({ id }: { id: string }): Promise<VideoMatchWire> =>
    guard(async () => {
      const a = await caller();
      await coachedMatch(a, id);
      return view(a, id);
    }),
);

/** A signed multipart upload into the private `match_video` slot (bytes never pass our API). */
export const requestMatchUpload = api(
  { expose: true, auth: true, sensitive: true, method: "POST", path: "/video/matches/:id/upload" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    name: string;
    mime: string;
    sizeBytes: number;
  }): Promise<VideoUploadStartWire> =>
    guard(async () => {
      const a = await caller();
      const { m } = await coachedMatch(a, req.id);
      if (m.videoState !== "none")
        throw APIError.failedPrecondition("This match already has its video");
      // The session's recording is being filed as this match's video (Cameras 2): the upload waits for it.
      if (copyUnderWay(m))
        throw coded.failedPrecondition(
          "video_match_session_copy_under_way",
          "The session's recording is being filed as this match's video",
        );
      // Ids only are stored; the part links are signed after, while the upload is pending.
      const stored = await once(a, "requestMatchUpload", req.idempotencyKey, async () => {
        const up = await files.requestVideoUpload(
          { ownerId: m.id, name: req.name, mime: req.mime, sizeBytes: req.sizeBytes },
          { authData: a },
        );
        await withTenant(await getOrm(), a, async (em) => {
          const row = await em.findOneOrFail(VideoMatchRow, { id: m.id as never });
          row.fileId = up.file.id as never;
          await em.flush();
        });
        return { fileId: up.file.id };
      });
      return signedUploadStart(a, m.id, stored);
    }),
);

/** Every part is up: the video is stored (30 days) and the per-match workflow starts. */
export const matchUploaded = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/matches/:id/uploaded",
  },
  async (req: { idempotencyKey: Header<"Idempotency-Key">; id: string }): Promise<VideoMatchWire> =>
    guard(async () => {
      const a = await caller();
      const { m, fixture } = await coachedMatch(a, req.id);
      // The runner first: anything but the local fake is refused before anything changes. A Cloud
      // Run choice whose gates passed, with no worker target to dispatch to, waits (ACA-3996).
      const choice = await runnerChoice(a, "match");
      const waiting = matchWaitsForCapacity(choice);
      const runner = waiting ? null : runnerFor(choice.value, choiceGates(choice));
      return once(a, "matchUploaded", req.idempotencyKey, async () => {
        if (m.videoState === "stored" && m.status !== "awaiting_upload") return view(a, m.id);
        if (!m.fileId) throw APIError.failedPrecondition("Upload the video first");
        const done = await files.completeVideoUpload(
          { ownerId: m.id, fileId: m.fileId },
          { authData: a },
        );
        await withTenant(await getOrm(), a, async (em) => {
          const row = await em.findOneOrFail(VideoMatchRow, { id: m.id as never });
          const now = new Date();
          row.objectKey = done.objectKey;
          row.videoState = "stored";
          row.uploadedAt = now;
          row.retentionUntil = new Date(now.getTime() + RAW_RETENTION_MS);
          await em.flush();
          await recordAudit(a, a.tenantID, {
            action: "video_match.uploaded",
            scopePath: scopeOf(a),
            target: { type: "video_match", id: row.id, label: "match video" },
            changes: [
              { field: "sizeBytes", after: done.file.sizeBytes, class: "internal" },
              { field: "runner", after: runner ? runner.name : WAITING_RUNNER, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
        });
        // Two upload calls at once (two keys): only one creates the job, the other is aborted.
        if (runner) await startWorkflow(a, m.id, fixture, runner, { firstJob: true });
        else await queueWaitingJob(a, m.id, { firstJob: true });
        return view(a, m.id);
      });
    }),
);

/**
 * A failed analysis tried again, once the coach has read the failed notice or the failed state:
 * only a match whose last job failed and whose raw video is still kept (30 days), at most
 * `MAX_ANALYSIS_ATTEMPTS` jobs per match (GPU time is real money). Same gates as the first start:
 * the runner, the AI budget and the Video Analytics allowance are asked again.
 */
export const MAX_ANALYSIS_ATTEMPTS = 3;
export const retryMatchAnalysis = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/video/matches/:id/retry" },
  async (req: { idempotencyKey: Header<"Idempotency-Key">; id: string }): Promise<VideoMatchWire> =>
    guard(async () => {
      const a = await caller();
      const { m, fixture } = await coachedMatch(a, req.id);
      const choice = await runnerChoice(a, "match");
      const waiting = matchWaitsForCapacity(choice);
      const runner = waiting ? null : runnerFor(choice.value, choiceGates(choice));
      return once(a, "retryMatchAnalysis", req.idempotencyKey, async () => {
        if (m.status !== "failed")
          throw APIError.failedPrecondition("Only a failed analysis can be tried again");
        if (m.videoState !== "stored" || !m.fileId)
          throw APIError.failedPrecondition(
            "The raw video is no longer kept (30 days after upload): delete this analysis and start a new one",
          );
        const attempts = await withTenant(await getOrm(), a, (em) =>
          em.count(VideoJobRow, { matchId: m.id as never, kind: "match" }),
        );
        if (attempts >= MAX_ANALYSIS_ATTEMPTS)
          throw APIError.failedPrecondition(
            `This match was already tried ${MAX_ANALYSIS_ATTEMPTS} times; ask support`,
          );
        // One retry at a time: the match moves failed → processing atomically, so two requests
        // (two keys) cannot both start a job.
        const claimed = await withTenant(await getOrm(), a, (em) =>
          em.nativeUpdate(
            VideoMatchRow,
            { id: m.id as never, status: "failed" },
            { status: "processing" },
          ),
        );
        if (claimed !== 1)
          throw APIError.failedPrecondition("Only a failed analysis can be tried again");
        try {
          if (runner) await startWorkflow(a, m.id, fixture, runner);
          else await queueWaitingJob(a, m.id);
        } catch (e) {
          // Refused before a job existed (budget, allowance, runner): the match is failed again,
          // so the coach can try later. A job that was created settles the match itself.
          await withTenant(await getOrm(), a, async (em) => {
            const open = await em.count(VideoJobRow, {
              matchId: m.id as never,
              kind: "match",
              status: { $in: ["queued", "running"] },
            });
            if (!open)
              await em.nativeUpdate(
                VideoMatchRow,
                { id: m.id as never, status: "processing" },
                { status: "failed" },
              );
          });
          throw e;
        }
        // Recorded once the retry really started (a lost claim or a refused start is not a retry).
        await recordAudit(a, a.tenantID, {
          action: "video_match.retried",
          scopePath: scopeOf(a),
          target: { type: "video_match", id: m.id, label: "match video" },
          changes: [
            { field: "attempt", after: attempts + 1, class: "internal" },
            { field: "runner", after: runner ? runner.name : WAITING_RUNNER, class: "internal" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
        return view(a, m.id);
      });
    }),
);

/**
 * The coach cancels the run that is going (the "Cancel this run" of a retry): the Batch job is
 * ended, its videos given back, and the match is `failed` again so it can be tried again or
 * deleted. Nothing is told to the coach (they did it). Only a match that is processing.
 */
export const cancelMatchAnalysis = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/video/matches/:id/cancel" },
  async (req: { idempotencyKey: Header<"Idempotency-Key">; id: string }): Promise<VideoMatchWire> =>
    guard(async () => {
      const a = await caller();
      const { m } = await coachedMatch(a, req.id);
      return once(a, `cancelMatchAnalysis:${m.id}`, req.idempotencyKey, async () => {
        if (m.status !== "processing")
          throw APIError.failedPrecondition("Only an analysis that is running can be cancelled");
        await cancelOpenBatchJobs(a.tenantID, m.id);
        // Runs that are not remote (the local runners) have no process to end: give their videos
        // back (the fake is never metered) and close them here. Batch and Cloud Run jobs were
        // stopped and released just above.
        const local = await withTenant(await getOrm(), a, (em) =>
          em.find(VideoJobRow, {
            matchId: m.id as never,
            kind: "match",
            status: { $in: ["queued", "running"] },
            // A waiting request (ACA-3996) reserved nothing: there is nothing to give back.
            runner: { $nin: [...REMOTE_RUNNERS, WAITING_RUNNER] },
          }),
        );
        for (const j of local)
          await allowanceFor(j.runner as "fake" | "rfdetr" | "batch")
            .release(a, j.id as string, "cancelled")
            .catch((e) =>
              // Idempotent on the ledger's side; the hourly reservation-expiry job gives it back too.
              warn("video: allowance release on cancel failed", {
                job: j.id,
                error: e instanceof Error ? e.message : "unknown",
              }),
            );
        await withTenant(await getOrm(), a, async (em) => {
          await em.nativeUpdate(
            VideoJobRow,
            { matchId: m.id as never, kind: "match", status: { $in: ["queued", "running"] } },
            { status: "failed", errorCode: "cancelled", finishedAt: new Date() },
          );
          await em.nativeUpdate(
            VideoMatchRow,
            { id: m.id as never, status: "processing" },
            { status: "failed" },
          );
        });
        await recordAudit(a, a.tenantID, {
          action: "video_match.cancelled",
          scopePath: scopeOf(a),
          target: { type: "video_match", id: m.id, label: "match video" },
          idempotencyKey: req.idempotencyKey,
        });
        return view(a, m.id);
      });
    }),
);

export const matchIdentities = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/video/matches/:id/identities",
  },
  async ({ id }: { id: string }): Promise<VideoIdentitiesWire> =>
    guard(async () => {
      const a = await caller();
      const { m, fixture } = await coachedMatch(a, id);
      const consented = await consentedAthletes(
        a,
        fixture.roster.map((r) => r.athleteId),
      );
      const statsOn = await playerStatsOn(a);
      return withTenant(await getOrm(), a, (em) =>
        identitiesWire(em, m, fixture, consented, statsOn),
      );
    }),
);

/**
 * The coach confirms who a track is (or clears it). Only a roster athlete of our team with a
 * current video analysis consent can be assigned, to one track of our side at a time.
 */
export const setTrackIdentity = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/video/matches/:id/identities/:trackId",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    trackId: string;
    athleteId: string | null;
  }): Promise<VideoIdentityWire> =>
    guard(async () => {
      const a = await caller();
      const { m, fixture } = await coachedMatch(a, req.id);
      if (m.status !== "review" && m.status !== "approved")
        throw APIError.failedPrecondition("The analysis isn't ready for review yet");
      const athleteId = req.athleteId ?? null;
      let consented = new Set<string>();
      if (athleteId) {
        fromPublicId("athlete", athleteId);
        if (!fixture.roster.some((r) => r.athleteId === athleteId))
          throw APIError.invalidArgument("Only a player of this team can be assigned");
        consented = await consentedAthletes(a, [athleteId]);
        if (!consented.has(athleteId))
          throw APIError.failedPrecondition(
            "This player has no video analysis consent: they stay unidentified",
          );
      }
      const statsOn = await playerStatsOn(a);
      return once(a, "setTrackIdentity", req.idempotencyKey, async () =>
        withTenant(await getOrm(), a, async (em) => {
          const t = await em.findOne(VideoTrackIdentityRow, {
            matchId: m.id as never,
            trackId: req.trackId,
          });
          if (!t) throw APIError.notFound(NOT_FOUND);
          if (t.teamSide !== m.teamSide || t.role === "referee")
            throw APIError.failedPrecondition("Only a player of our team can be identified");
          if (athleteId) {
            const other = await em.findOne(VideoTrackIdentityRow, {
              matchId: m.id as never,
              athleteId: athleteId as never,
              trackId: { $ne: t.trackId },
            });
            if (other)
              throw APIError.failedPrecondition("This player is already linked to another track");
          }
          await linkTrack(em, t, athleteId, a.userID);
          await em.flush();
          await recordAudit(a, a.tenantID, {
            action: "video_match.identity_set",
            scopePath: scopeOf(a),
            target: { type: "video_match", id: m.id, label: t.trackId },
            changes: [
              { field: "trackId", after: t.trackId, class: "internal" },
              { field: "linked", after: athleteId !== null, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          const all = await identitiesWire(em, m, fixture, consented, statsOn);
          return all.identities.find((x) => x.trackId === t.trackId)!;
        }),
      );
    }),
);

/**
 * "Review and share": confident numbers of linked, still-consented athletes go to development
 * (metric readings + coach-approved card suggestions); families see them from here on. A sample
 * result (the demo engine's, `sample-result.ts`) is shared labelled but never goes to development:
 * no reading, no PlayerCard suggestion (the console says so on share).
 */
export const approveMatch = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/video/matches/:id/approve" },
  async (req: { idempotencyKey: Header<"Idempotency-Key">; id: string }): Promise<VideoMatchWire> =>
    guard(async () => {
      const a = await caller();
      const { m, fixture } = await coachedMatch(a, req.id);
      if (m.status === "approved") return view(a, m.id);
      if (m.status !== "review")
        throw APIError.failedPrecondition("The analysis isn't ready for review yet");
      const statsOn = await playerStatsOn(a);
      return once(a, "approveMatch", req.idempotencyKey, async () => {
        const linked = await withTenant(await getOrm(), a, (em) =>
          em.find(VideoTrackIdentityRow, {
            matchId: m.id as never,
            athleteId: { $ne: null },
          }),
        );
        const consented = await consentedAthletes(
          a,
          linked.map((t) => t.athleteId as string),
        );
        const sample = await withTenant(await getOrm(), a, (em) => matchSample(em, m.id));
        const athletes = await withTenant(await getOrm(), a, async (em) => {
          const out: {
            athleteId: string;
            metrics: { metric: string; value: number; confidence: number }[];
          }[] = [];
          // Goals and saves count only as the coach confirmed or added them (G-10): the events of
          // the review, not the worker's guess, become each player's goals / saves.
          const reviewed = await em.find(VideoEventRow, {
            matchId: m.id,
            removedAt: null,
            kind: { $in: [...VIDEO_COACH_CONFIRMED_KINDS] },
          });
          const job = await em.findOne(
            VideoJobRow,
            { matchId: m.id, kind: "match", status: "succeeded" },
            { orderBy: { createdAt: "desc" } },
          );
          for (const t of linked) {
            const ath = t.athleteId as string;
            if (!consented.has(ath)) {
              // Consent ended since the coach linked them: unlinked, nothing is shared. The row is
              // read in this transaction so the unlink is written with it.
              const row = await em.findOneOrFail(VideoTrackIdentityRow, { id: t.id as never });
              await linkTrack(em, row, null, null);
              continue;
            }
            if (job) {
              await em.nativeDelete(VideoPlayerMetricRow, {
                matchId: m.id,
                trackId: t.trackId,
                metric: { $in: Object.values(VIDEO_METRIC_OF_CONFIRMED_KIND) },
              });
              for (const c of confirmedGoalSaveMetrics(
                reviewed.map((e) => ({
                  kind: e.kind,
                  trackId: e.trackId ?? null,
                  source: e.source,
                })),
                t.trackId,
              ))
                em.create(VideoPlayerMetricRow, {
                  id: newPublicId("videoMetric"),
                  tenantId: a.tenantID,
                  matchId: m.id,
                  jobId: job.id,
                  trackId: t.trackId,
                  // Linked and consented (checked above), like the track's other numbers.
                  athleteId: ath,
                  metric: c.metric,
                  value: c.value,
                  confidence: c.confidence,
                });
              await em.flush();
            }
            const ms = await em.find(VideoPlayerMetricRow, {
              matchId: m.id as never,
              trackId: t.trackId,
            });
            const confident = ms.filter(
              (x) => videoConfident(x.confidence) && (statsOn || !isStatsMetric(x.metric)),
            );
            if (confident.length)
              out.push({
                athleteId: ath,
                metrics: confident.map((x) => ({
                  metric: x.metric,
                  value: x.value,
                  confidence: x.confidence,
                })),
              });
          }
          await em.flush();
          // Review is over: our tracks nobody consented for keep no number and no metrics.
          await excludeUnlinked(em, await em.findOneOrFail(VideoMatchRow, { id: m.id as never }));
          return out;
        });
        // Demo-engine numbers stay here, labelled: development would keep them unlabelled.
        if (athletes.length && mayLeaveVideoAnalysis(sample))
          await development.recordVideoMeasurements(
            {
              matchId: m.id,
              sportKey: m.sportKey,
              teamId: fixture.teamId,
              measuredAt: m.startsAt.toISOString(),
              athletes,
            },
            { authData: a },
          );
        await withTenant(await getOrm(), a, async (em) => {
          const row = await em.findOneOrFail(VideoMatchRow, { id: m.id as never });
          // An event a coach added while the measurements were being recorded can still name an
          // unlinked track: review is over now, so nothing may be tied to one.
          await excludeUnlinked(em, row);
          row.status = "approved";
          row.approvedBy = a.userID as never;
          row.approvedAt = new Date();
          await em.flush();
          await recordAudit(a, a.tenantID, {
            action: "video_match.approved",
            scopePath: scopeOf(a),
            target: { type: "video_match", id: row.id, label: "match video" },
            changes: [
              { field: "athletes", after: athletes.length, class: "internal" },
              { field: "sample", after: sample, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
        });
        // Player highlight reels (video.highlights, off by default): cut for the coach to approve.
        await afterMatchApproved(a, m.id, fixture);
        // The data platform (video.analysis.dataPlatform, ADR 0080): aggregates, search, and the
        // tracking file kept to the ball and our consented players.
        await afterApprovedPlatform(a, String(m.id));
        return view(a, m.id);
      });
    }),
);

/** Delete the analysis and its raw video (approved readings stay in development). */
export const deleteVideoMatch = api(
  { expose: true, sensitive: true, auth: true, method: "DELETE", path: "/video/matches/:id" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<{ ok: boolean }> =>
    guard(async () => {
      const a = await caller();
      const { m } = await coachedMatch(a, req.id);
      return once(a, "deleteVideoMatch", req.idempotencyKey, async () => {
        // A job still out on AWS Batch or the Doha Cloud Run job is stopped and its videos given
        // back (batch-runner.ts).
        await cancelOpenBatchJobs(a.tenantID, m.id);
        // Job outputs have no files row and the job rows go with the match: remove them first.
        await purgeMatchJobOutputs(a.tenantID, m.id);
        // Its face-blurred copies go with it too (blur.ts).
        await purgeBlursOf(a.tenantID, m.id);
        await files.purgeMatchVideo({ tenantId: a.tenantID, ownerId: m.id });
        await removeMatchHighlights(a, m.id);
        // Its tracking file goes before the record (strict removal; ADR 0080).
        await deleteTrackingFile(a.tenantID, String(m.id), "retention");
        await removeMatchNote(a, m.id);
        await withTenant(await getOrm(), a, async (em) => {
          await em.nativeDelete(VideoMatchRow, { id: m.id as never });
          // Its aggregate rows went with it: the team's season is rebuilt without them.
          await rebuildSeason(em, String(m.teamId), videoSeasonKey(m.startsAt));
          await recordAudit(a, a.tenantID, {
            action: "video_match.deleted",
            scopePath: scopeOf(a),
            target: { type: "video_match", id: m.id, label: "match video" },
            idempotencyKey: req.idempotencyKey,
          });
        });
        return { ok: true };
      });
    }),
);

/**
 * Approved video numbers for one fixture, per persona: a guardian sees their own children, an
 * adult athlete themself, the coach of the team every identified player. Only consented,
 * coach-confirmed athletes and only numbers at or above the family threshold. Each match names
 * who shared it (the approving staff member's display name from identity, V23), read once for
 * the matches answered and only after the visibility checks.
 */
export async function summaryFor(a: Caller, fixtureId: string): Promise<VideoSummaryWire> {
  fromPublicId("fixture", fixtureId);
  const matches = await withTenant(await getOrm(), a, (em) =>
    em.find(VideoMatchRow, { fixtureId: fixtureId as never, status: "approved" }),
  );
  if (!matches.length) return { fixtureId, matches: [] };
  const statsOn = await playerStatsOn(a);
  let visible: Map<string, string>;
  let coach: Awaited<ReturnType<typeof coachedFixture>> | null = null;
  try {
    coach = await coachedFixture(a, fixtureId);
  } catch {
    coach = null;
  }
  if (coach)
    visible = new Map(coach.roster.map((r) => [r.athleteId, r.name.split(" ")[0] ?? r.name]));
  else visible = await familyAthletes(a);
  const shown = await withTenant(await getOrm(), a, async (em) => {
    const out: (Omit<VideoSummaryWire["matches"][number], "sharedBy"> & {
      approvedBy: string | null;
    })[] = [];
    for (const m of matches) {
      if (coach && coach.teamId !== m.teamId) continue;
      const linked = await em.find(VideoTrackIdentityRow, {
        matchId: m.id as never,
        athleteId: { $in: [...visible.keys()] as never[] },
      });
      if (!linked.length) continue;
      const consented = await consentedAthletes(
        a,
        linked.map((t) => t.athleteId as string),
      );
      const athletes = [];
      for (const t of linked) {
        const ath = t.athleteId as string;
        if (!consented.has(ath)) continue;
        const ms = await em.find(
          VideoPlayerMetricRow,
          { matchId: m.id as never, trackId: t.trackId },
          { orderBy: { metric: "asc" } },
        );
        const metrics = ms
          .filter((x) => videoConfident(x.confidence) && (statsOn || !isStatsMetric(x.metric)))
          .map(metricWire);
        if (metrics.length)
          athletes.push({ athleteId: ath, firstName: visible.get(ath)!, metrics });
      }
      if (athletes.length)
        out.push({
          matchId: m.id,
          sportKey: m.sportKey,
          approvedAt: (m.approvedAt ?? m.createdAt).toISOString(),
          approvedBy: (m.approvedBy as string | null) ?? null,
          athletes,
          ...(await matchResultFacts(em, m.id)),
        });
    }
    return out;
  });
  const names = await sharedByNames(shown.flatMap((m) => (m.approvedBy ? [m.approvedBy] : [])));
  return {
    fixtureId,
    matches: shown.map(({ approvedBy, ...m }) => ({
      ...m,
      sharedBy: (approvedBy && names.get(approvedBy)) || null,
    })),
  };
}

export const videoSummary = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/video/fixtures/:fixtureId/summary",
  },
  async ({ fixtureId }: { fixtureId: string }): Promise<VideoSummaryWire> =>
    guard(async () => {
      const a = await caller();
      return summaryFor(a, fixtureId);
    }),
);

// --- venue calibration (video.analysis.calibration) --------------------------------------------

/** The calibration flag on, else not_found (the endpoints do not exist for this academy). */
async function requireCalibrationOn(a: Caller): Promise<void> {
  if (!(await calibrationOn(a))) throw APIError.notFound(NOT_FOUND);
}

async function calibrationView(a: Caller, m: { id: string; sportKey: string }, venue: string) {
  const row = await withTenant(await getOrm(), a, (em) =>
    em.findOne(VideoVenueCalibrationRow, { venueKey: videoVenueKey(venue), sportKey: m.sportKey }),
  );
  const pitch = row
    ? { lengthM: row.pitchLengthM, widthM: row.pitchWidthM }
    : sportVideo(m.sportKey).pitch;
  return {
    matchId: m.id,
    venue,
    sportKey: m.sportKey,
    pitch,
    landmarks: videoLandmarks(m.sportKey, pitch),
    calibration: row
      ? {
          points: row.points.map((p) => ({ landmark: p.landmark, u: p.u, v: p.v })),
          setAt: row.setAt.toISOString(),
          setByMe: row.setBy === a.userID,
        }
      : null,
  } satisfies VideoCalibrationWire;
}

/** The match venue's pitch calibration and the landmarks a coach can mark. */
export const matchCalibration = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/video/matches/:id/calibration",
  },
  async ({ id }: { id: string }): Promise<VideoCalibrationWire> =>
    guard(async () => {
      const a = await caller();
      await requireCalibrationOn(a);
      const { m, fixture } = await coachedMatch(a, id);
      return calibrationView(a, m, fixture.venue);
    }),
);

/**
 * The coach marks four or more landmarks on the match video (shares of the frame, read in their
 * own browser: no frame is sent) once per venue; later analyses at that venue use it. Optional
 * pitch size when the venue's pitch is not the sport's standard one.
 */
export const setMatchCalibration = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/video/matches/:id/calibration",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    points: VideoCalibrationPointWire[];
    pitch?: { lengthM: number; widthM: number } | null;
  }): Promise<VideoCalibrationWire> =>
    guard(async () => {
      const a = await caller();
      await requireCalibrationOn(a);
      const { m, fixture } = await coachedMatch(a, req.id);
      const pitch = req.pitch ?? sportVideo(m.sportKey).pitch;
      if (
        !(pitch.lengthM >= 10 && pitch.lengthM <= 150 && pitch.widthM >= 5 && pitch.widthM <= 100)
      )
        throw APIError.invalidArgument("The pitch size is outside 10-150 x 5-100 m");
      const points = (req.points ?? []).map((p) => ({
        landmark: String(p.landmark),
        u: Number(p.u),
        v: Number(p.v),
      }));
      const problem = checkVideoCalibration(m.sportKey, points, pitch);
      if (problem) throw APIError.invalidArgument(problem);
      const venueKey = videoVenueKey(fixture.venue);
      if (!venueKey) throw APIError.failedPrecondition("The fixture has no venue to calibrate");
      return once(a, "setMatchCalibration", req.idempotencyKey, async () => {
        await withTenant(await getOrm(), a, async (em) => {
          const prior = await em.findOne(VideoVenueCalibrationRow, {
            venueKey,
            sportKey: m.sportKey,
          });
          const row =
            prior ??
            em.create(VideoVenueCalibrationRow, {
              id: newPublicId("videoCalibration"),
              tenantId: a.tenantID as never,
              venueKey,
              venueLabel: fixture.venue.slice(0, 120),
              sportKey: m.sportKey,
              points,
              pitchLengthM: pitch.lengthM,
              pitchWidthM: pitch.widthM,
              setBy: a.userID as never,
              setAt: new Date(),
            });
          row.points = points;
          row.pitchLengthM = pitch.lengthM;
          row.pitchWidthM = pitch.widthM;
          row.setBy = a.userID as never;
          row.setAt = new Date();
          await em.flush();
          await recordAudit(a, a.tenantID, {
            action: "video_match.calibration_set",
            scopePath: scopeOf(a),
            target: { type: "video_match", id: m.id, label: fixture.venue.slice(0, 60) },
            changes: [
              { field: "points", after: points.length, class: "internal" },
              { field: "replaced", after: prior !== null, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
        });
        // A session's recording (Cameras 2): the marks are the camera's own picture, so its pitch share follows them
        // (the cameras list says how much of the pitch it sees). Best effort: the calibration stands either way.
        const cameraId = m.source === "session_recording" ? cameraIdOf(m) : null;
        if (cameraId)
          await facilities
            .recordCameraPitch(
              {
                cameraId,
                sportKey: m.sportKey,
                points,
                lengthM: pitch.lengthM,
                widthM: pitch.widthM,
              },
              { authData: a },
            )
            .catch(() => warn("video: the camera's pitch share was not updated"));
        return calibrationView(a, m, fixture.venue);
      });
    }),
);
