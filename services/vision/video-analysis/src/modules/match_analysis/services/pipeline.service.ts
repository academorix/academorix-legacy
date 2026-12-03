import {
  parseVideoResult,
  sportVideo,
  VIDEO_FAMILY_CONFIDENCE,
  VIDEO_PLAYER_STATS_METRICS,
  videoConfident,
  videoDetectedConfidence,
  videoLandmarks,
  videoVenueKey,
  type VideoResultV1,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { ai, files } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs } from "#lib/synthetic-auth";
import { noticeCoach } from "../functions/analysis-notice.function";
import {
  calibrationOn,
  consentedAthletes,
  dataPlatformOn,
  matchDataOn,
  playerStatsOn,
  studioMomentOn,
  type CoachedFixture,
} from "./access.service";
import {
  VideoEventRow,
  VideoJobRow,
  VideoMatchRow,
  VideoPlayerMetricRow,
  VideoTrackHeatmapRow,
  VideoTrackIdentityRow,
  VideoTrackPathRow,
  VideoVenueCalibrationRow,
  type RosterSnapshot,
  type VideoJob,
  type VideoMatch,
  type VideoPlayerMetric,
  type VideoTrackIdentity,
} from "../../../database/entities/entities";
import {
  eventExtras,
  keptPeriodMetrics,
  matchDataSpecFor,
  storedPeriods,
} from "../../video_analysis/functions/match-data-rules";
import {
  VideoMatchPeriodRow,
  VideoPeriodMetricRow,
  VideoTagMarkRow,
} from "../../video_analysis/functions/match-data-entities";
import { getOrm } from "../../../database/orm";
import {
  allowanceMinutes,
  VIDEO_ALLOWANCE_MISSING,
  allowanceFor,
  videoAllowanceRegistered,
} from "./allowance.service";
import {
  deadlineFor,
  isRemoteRunner,
  REMOTE_RUNNERS,
  workerSpecOf,
} from "../functions/batch-plan.function";
import { blurForGpuJob } from "../../blur/services/blur-hold.service";
import { blurReady } from "../../blur/functions/blur-rules.function";
import {
  identifiableByNumber,
  keptShirtNumber,
  narrowConsentSnapshot,
  parseConsentSnapshot,
  rosterConsentSnapshot,
  type RosterEntry,
  type VideoConsentSnapshot,
} from "../../consent/functions/consent-snapshot.function";
import { CLOUDRUN_GPU } from "../functions/runner-choice.function";
import { isWaitingRunner, WAITING_RUNNER } from "../../cloudrun/functions/worker-target.function";
import { trackingAfterResult } from "../../video_analysis/functions/tracking-hold";
import {
  forgetPlatformAthlete,
  forgetPlatformTracks,
} from "../../video_analysis/functions/tracking-store";
import { footageMinutesFor, footageSecondsOf } from "../../kind/functions/kind-jobs-rules.function";
import type { VideoJobRunner, VideoJobSpec } from "./runner.service";
import {
  resultProcessedIn,
  type ProcessedIn,
} from "../../video_analysis/functions/processing-place.function";
import { isSampleResult, resultRun } from "../../sample/functions/sample-result.function";
import type {
  VideoIdentitiesWire,
  VideoIdentityWire,
  VideoJobWire,
  VideoMatchWire,
  VideoMetricWire,
} from "../../video_analysis/functions/wire.function";

/*
 * The per-match pipeline (ADR 0041 rule 1): start a job through the runner seam, load and
 * validate its result (`VideoResultV1`, the shared schema), meter its GPU seconds into credits,
 * store tracks / events / metrics, and suggest identities by shirt number among CONSENTED roster
 * athletes only (a coach confirms; nothing is linked automatically). Who a job may identify is read
 * from consent when it starts and kept on the job (consent-snapshot.ts, V3): the worker reads only
 * those athletes' shirt numbers, and at load a number is kept only for one still consented. Every
 * write runs inside `withTenant` for the caller's academy; service calls run outside the transaction.
 */

type Caller = AuthData & { tenantID: string };
type Em = EntityManager;

export const RAW_RETENTION_MS = 30 * 86_400_000;
/** Sampled positions for Coach Studio moments: one a second (`video.studioMoment`). */
export const VIDEO_MOMENT_STEP_MS = 1000;
/** Remote jobs (GPU batch or Doha CPU) one academy may have queued or running at once: the cost cap. */
export const MAX_OPEN_BATCH_JOBS = 2;
/** Remote jobs of every kind count (a highlight cut on the CPU job holds a slot like a match). */
/**
 * The academy's open remote jobs against the cap. A Doha blur pass is not counted on its own: it is
 * started only for a GPU job that passed the cap first, and counts with that job (blur.ts).
 */
export const openRemoteJobs = (em: Em) =>
  em.count(VideoJobRow, {
    runner: { $in: [...REMOTE_RUNNERS] },
    status: { $in: ["queued", "running"] },
    kind: { $ne: "blur" },
  });
export const tooManyOpenJobs = () =>
  APIError.resourceExhausted(
    `This academy already has ${MAX_OPEN_BATCH_JOBS} analyses waiting for a GPU; try again when one finishes`,
  );
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export const inTenant = async <T>(tenantId: string, fn: (em: Em) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

// --- views ------------------------------------------------------------------------------------

export const metricWire = (m: Pick<VideoPlayerMetric, "metric" | "value" | "confidence">) =>
  ({
    metric: m.metric,
    value: m.value,
    confidence: m.confidence,
    confident: videoConfident(m.confidence),
  }) satisfies VideoMetricWire;

const jobWire = (j: VideoJob): VideoJobWire => ({
  id: j.id,
  stage: j.stage,
  status: j.status,
  attempts: j.attempts,
  runner: j.runner,
  gpuSeconds: j.gpuSeconds,
  credits: j.credits,
  errorCode: j.errorCode ?? null,
  finishedAt: iso(j.finishedAt),
});

export async function latestJob(em: Em, matchId: string): Promise<VideoJob | null> {
  // A match's own analysis runs only: a highlight cut on the CPU job keeps the match id too.
  return em.findOne(
    VideoJobRow,
    { matchId: matchId as never, kind: "match" },
    { orderBy: { createdAt: "desc" } },
  );
}

/**
 * Whether the match's result was made by the demo engine (`sample-result.ts`): the runner of the
 * run whose output the match shows. Every read of a match's analysis output carries it.
 */
export async function matchSample(em: Em, matchId: string): Promise<boolean> {
  return (await matchResultFacts(em, matchId)).sample;
}

/**
 * What every read of a match's analysis output says about the run that made it: `sample` (the demo
 * engine's, `sample-result.ts`) and `processedIn` (the EU or the US when it was analysed outside Doha, else
 * null; `processing-place.ts`). `processedIn` comes only from the newest run that SUCCEEDED, the one whose
 * result is shown: with none (a first run queued, running or failed) it is null, even on the GPU
 * job, and so is a demo-engine result. Server-set; the apps only draw it.
 */
export async function matchResultFacts(
  em: Em,
  matchId: string,
): Promise<{ sample: boolean; processedIn: ProcessedIn | null }> {
  const runs = await em.find(VideoJobRow, { matchId: matchId as never, kind: "match" });
  const run = resultRun(runs);
  return {
    sample: isSampleResult(run?.runner),
    processedIn: resultProcessedIn(runs),
  };
}

export async function matchWire(em: Em, m: VideoMatch): Promise<VideoMatchWire> {
  const job = await latestJob(em, m.id);
  const tries = await em.count(VideoJobRow, { matchId: m.id as never, kind: "match" });
  const { sample, processedIn: where } = await matchResultFacts(em, m.id);
  const ids = await em.find(VideoTrackIdentityRow, { matchId: m.id as never });
  const ours = ids.filter((t) => isOurs(m, t));
  // Only for jobs from before the Video Analytics allowance, which still carry credits.
  const perMinute =
    job && job.status === "succeeded" && m.durationS && job.credits > 0
      ? Math.round((job.credits / (m.durationS / 60)) * 10) / 10
      : null;
  return {
    id: m.id,
    fixtureId: m.fixtureId,
    teamId: m.teamId,
    sportKey: m.sportKey,
    teamSide: m.teamSide,
    startsAt: m.startsAt.toISOString(),
    status: m.status,
    videoState: m.videoState,
    durationS: m.durationS ?? null,
    uploadedAt: iso(m.uploadedAt),
    retentionUntil: iso(m.retentionUntil),
    createdAt: m.createdAt.toISOString(),
    approvedAt: iso(m.approvedAt),
    job: job ? jobWire(job) : null,
    tries,
    lastTryAt: iso(job?.createdAt),
    creditsPerMatchMinute: perMinute,
    counts: {
      tracks: ours.length,
      identified: ours.filter((t) => t.athleteId).length,
      toConfirm: ours.filter((t) => !t.athleteId && t.suggestedAthleteId).length,
    },
    confidenceThreshold: VIDEO_FAMILY_CONFIDENCE,
    sample,
    processedIn: where,
    // ACA-3996: the latest run is queued with no worker target ("Waiting for processing capacity").
    waitingForCapacity: !!job && job.status === "queued" && isWaitingRunner(job.runner),
  };
}

export async function identitiesWire(
  em: Em,
  m: VideoMatch,
  fixture: CoachedFixture,
  consented: Set<string>,
  statsOn = false,
): Promise<VideoIdentitiesWire> {
  const names = new Map(fixture.roster.map((r) => [r.athleteId, r.name]));
  const ids = await em.find(
    VideoTrackIdentityRow,
    { matchId: m.id as never },
    { orderBy: { trackId: "asc" } },
  );
  const metrics = await em.find(VideoPlayerMetricRow, { matchId: m.id as never });
  const byTrack = new Map<string, VideoPlayerMetric[]>();
  for (const x of metrics) {
    // Stored while the stats flag was on; hidden again when it is turned off.
    if (!statsOn && VIDEO_PLAYER_STATS_METRICS.includes(x.metric as never)) continue;
    byTrack.set(x.trackId, [...(byTrack.get(x.trackId) ?? []), x]);
  }
  const heat = new Map(
    statsOn
      ? (await em.find(VideoTrackHeatmapRow, { matchId: m.id as never })).map((h) => [
          h.trackId,
          { cols: h.cols, rows: h.rows, cells: [...h.cells] },
        ])
      : [],
  );
  const identities: VideoIdentityWire[] = ids
    .map((t) => ({
      trackId: t.trackId,
      teamSide: t.teamSide,
      role: t.role,
      shirtNumber: t.shirtNumber ?? null,
      numberConfidence: t.numberConfidence,
      avgXM: t.avgXM,
      avgYM: t.avgYM,
      ours: isOurs(m, t),
      athleteId: t.athleteId ?? null,
      athleteName: t.athleteId ? (names.get(t.athleteId) ?? null) : null,
      suggestedAthleteId: t.suggestedAthleteId ?? null,
      suggestedName: t.suggestedAthleteId ? (names.get(t.suggestedAthleteId) ?? null) : null,
      confirmed: !!t.athleteId && !!t.confirmedAt,
      metrics: (byTrack.get(t.trackId) ?? []).map(metricWire),
      heatmap: heat.get(t.trackId) ?? null,
    }))
    .sort((x, y) => Number(y.ours) - Number(x.ours) || trackOrder(x.trackId, y.trackId));
  const roster = fixture.roster.map((r) => ({
    athleteId: r.athleteId,
    name: r.name,
    shirtNumber: r.jersey,
    consented: consented.has(r.athleteId),
  }));
  return {
    matchId: m.id,
    teamSide: m.teamSide,
    pitch:
      m.pitchLengthM && m.pitchWidthM ? { lengthM: m.pitchLengthM, widthM: m.pitchWidthM } : null,
    identities,
    roster,
    notConsented: roster.filter((r) => !r.consented).length,
    playerStats: statsOn,
    ...(await matchResultFacts(em, m.id)),
  };
}

/** A player of our side (not the opponents, a referee or a track with no side). */
export const isOurs = (
  m: Pick<VideoMatch, "teamSide">,
  t: { teamSide: string; role: string },
): boolean => t.teamSide === m.teamSide && t.role !== "referee";

/** The ball's sampled positions (`video_track_paths.track_id`): no person, always kept. */
export const BALL_TRACK = "ball";

const trackOrder = (a: string, b: string) => Number(a.slice(1)) - Number(b.slice(1));

// --- the workflow -----------------------------------------------------------------------------

/**
 * The consent gate's read (V3): of the roster, who has a current video consent, as safety answers
 * the caller now. The snapshot is recorded on the job and decides which shirt numbers the worker
 * reads (consent-snapshot.ts).
 */
export async function rosterConsent(
  a: Caller,
  roster: readonly RosterEntry[],
): Promise<VideoConsentSnapshot> {
  const consented = await consentedAthletes(
    a,
    roster.map((r) => r.athleteId),
  );
  return rosterConsentSnapshot(roster, consented);
}

/**
 * The consent read again when the worker's attempt starts (V3): only those of the job's snapshot
 * who are still consented stay, with their numbers (a withdrawal since the job was created leaves
 * here; nobody is added). Null when the job has no snapshot: it identifies nobody.
 */
export async function consentAtStart(
  a: Caller,
  job: Pick<VideoJob, "consentRecord" | "rosterSnapshot">,
): Promise<VideoConsentSnapshot | null> {
  const before = parseConsentSnapshot(job.consentRecord);
  if (!before) return null;
  const still = before.identified.length
    ? await consentedAthletes(a, before.identified)
    : new Set<string>();
  return narrowConsentSnapshot(before, still, job.rosterSnapshot ?? []);
}

/**
 * The job spec for a match: the sport's pitch and thresholds (`sportVideo`), the venue calibration
 * (only while `video.analysis.calibration` is on; landmarks resolved to metres here, so the worker
 * never sees a landmark name), the shirt numbers of our CONSENTED players only (numbers only; the job's
 * consent snapshot, read now when none is given) and our side. Everyone else's number is never read.
 */
export async function jobSpecFor(
  a: Caller,
  jobId: string,
  m: Pick<VideoMatch, "objectKey" | "durationS" | "sportKey" | "teamSide"> & { id?: string },
  fixture: CoachedFixture,
  runner: VideoJobRunner,
  consent?: VideoConsentSnapshot,
): Promise<VideoJobSpec> {
  if (runner.name === "fake")
    // The fake's scripted 6-a-side match: its fixture result was made with this spec.
    return {
      jobId,
      objectKey: m.objectKey ?? "",
      durationS: m.durationS ?? null,
      analysisFps: 5,
      pitch: { lengthM: 60, widthM: 40 },
      detector: "fake",
    };
  const cfg = sportVideo(m.sportKey);
  let pitch = cfg.pitch;
  let calibration: VideoJobSpec["calibration"] = null;
  if (await calibrationOn(a)) {
    const row = await inTenant(a.tenantID, (em) =>
      em.findOne(VideoVenueCalibrationRow, {
        venueKey: videoVenueKey(fixture.venue),
        sportKey: m.sportKey,
      }),
    );
    if (row) {
      pitch = { lengthM: row.pitchLengthM, widthM: row.pitchWidthM };
      const at = new Map(videoLandmarks(m.sportKey, pitch).map((l) => [l.key, l]));
      const points = row.points
        .filter((p) => at.has(p.landmark))
        .map((p) => ({ u: p.u, v: p.v, xM: at.get(p.landmark)!.xM, yM: at.get(p.landmark)!.yM }));
      if (points.length >= 4) calibration = { points };
    }
  }
  return {
    jobId,
    objectKey: m.objectKey ?? "",
    durationS: m.durationS ?? null,
    analysisFps: 5,
    pitch,
    detector: "rf-detr",
    speeds: {
      highSpeedMps: cfg.highSpeedMps,
      sprintMps: cfg.sprintMps,
      sprintMinS: cfg.sprintMinS,
      involvementRadiusM: cfg.involvementRadiusM,
    },
    heatmap: cfg.heatmap,
    calibration,
    // V3: only consented players' numbers (a non-consented child stays an anonymous track).
    squadNumbers: [...(consent ?? (await rosterConsent(a, fixture.roster))).numbers],
    ourSide: m.teamSide === "away" ? "away" : "home",
    // "Open this moment in Coach Studio": one position a second, only while its flag is on.
    paths: (await studioMomentOn(a)) ? { stepMs: VIDEO_MOMENT_STEP_MS } : null,
    // Match data (ACA-2829): the sport's rules and a coach's period marks, only while its flag is on
    // (with it off the spec has no such key, so a worker told nothing about it finds nothing).
    ...((await matchDataOn(a))
      ? {
          matchData: matchDataSpecFor(
            m.sportKey,
            m.id ? await coachPeriodMarks(a.tenantID, m.id) : [],
          ),
        }
      : {}),
    // The tracking file (ADR 0080): only a remote job writes one, and only while the flag is on.
    ...(isRemoteRunner(runner.name) && (await dataPlatformOn(a)) ? { trackingStore: true } : {}),
  };
}

/** The period marks a coach set for a match, in order (the worker uses them instead of finding the breaks). */
async function coachPeriodMarks(
  tenantId: string,
  matchId: string,
): Promise<{ startMs: number; endMs: number }[]> {
  const rows = await inTenant(tenantId, (em) =>
    em.find(VideoMatchPeriodRow, { matchId, source: "coach" }, { orderBy: { idx: "asc" } }),
  );
  return rows.map((r) => ({ startMs: r.startMs, endMs: r.endMs }));
}

/** The refusal of a second first start of one match (two upload calls at once): reload. */
export const ANALYSIS_ALREADY_STARTED = "This match's analysis has already started: reload";

/**
 * A match whose runner would need the remote video worker while there is no worker target (ACA-3996,
 * worker-target.function.ts): its request queues, honestly. One job row, `queued`, with the runner
 * `WAITING_RUNNER`, no external id, no spec, no deadline and no allowance reserved (nothing runs, so
 * nothing is metered); the match is `processing` and its view reads `waitingForCapacity`. Nothing is
 * dispatched: a waiting row is not a remote runner, so the worker protocol (404), the poll and the
 * open-job cap never see it. The coach may cancel it like any open run.
 */
export async function queueWaitingJob(
  a: Caller,
  matchId: string,
  opts: { firstJob?: boolean } = {},
): Promise<string> {
  const jobId = newPublicId("videoJob");
  await inTenant(a.tenantID, async (em) => {
    if (opts.firstJob) {
      // The same once-only start as `startWorkflow`: two upload calls create one job.
      await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
        `video-match-start:${matchId}`,
      ]);
      if ((await em.count(VideoJobRow, { matchId, kind: "match" })) > 0)
        throw APIError.aborted(ANALYSIS_ALREADY_STARTED);
    }
    const m = await em.findOneOrFail(VideoMatchRow, { id: matchId as never });
    em.create(VideoJobRow, {
      id: jobId,
      tenantId: a.tenantID as never,
      matchId: m.id,
      kind: "match",
      ownerId: m.id,
      footageSeconds: footageSecondsOf(m.durationS),
      // Nothing ran: no footage minutes are metered for a waiting request.
      footageMinutes: 0,
      stage: "frames",
      status: "queued",
      attempts: 0,
      runner: WAITING_RUNNER,
      gpuSeconds: 0,
      credits: 0,
      errorCode: null,
      createdAt: new Date(),
      startedAt: null,
      finishedAt: null,
      externalId: null,
      startedBy: a.userID as never,
      deadlineAt: null,
      workerSpec: null,
      rosterSnapshot: null,
      outputsClearedAt: null,
      blurId: null,
      blurVersion: null,
      // Read when (if ever) a worker picks it up, never kept from now.
      consentRecord: null,
      consentReadAt: null,
    });
    m.status = "processing";
    await em.flush();
  });
  return jobId;
}

/**
 * Create the job and run it. The local fake answers at once; the local worker runs in the
 * background and hands its result back through the same `ingestResult` (or fails the job). The
 * runner was chosen before; a remote runner (the GPU batch job, or the Doha CPU job on Cloud Run)
 * submits and its result arrives through the worker's signed callback or the poll (batch-runner.ts,
 * cloudrun-runner.ts). The gate runs first: `ai.admitExternal` (the
 * kill switch and the academy's AI switch with the current notice), then the Video Analytics
 * allowance is reserved (allowance.ts: the academy's cap, the plan's videos, packs). Refused,
 * nothing is created and the match keeps waiting with its stored video; a runner error or a failed
 * job releases the reservation; a loaded result settles it.
 */
export async function startWorkflow(
  a: Caller,
  matchId: string,
  fixture: CoachedFixture,
  runner: VideoJobRunner,
  opts: { firstJob?: boolean } = {},
): Promise<string> {
  await ai.admitExternal({ capability: "video.analysis" }, { authData: a });
  // A remote runner (GPU batch or the Doha CPU job) is queued, capped, metered and called back.
  const remote = isRemoteRunner(runner.name);
  if (remote) {
    // Fail closed twice over (runnerFor checks too): compute time is real money.
    if (!videoAllowanceRegistered()) throw APIError.failedPrecondition(VIDEO_ALLOWANCE_MISSING);
    // A quick refusal before anything is reserved; the count that holds is the locked one below.
    if ((await inTenant(a.tenantID, openRemoteJobs)) >= MAX_OPEN_BATCH_JOBS)
      throw tooManyOpenJobs();
  }
  const match = await inTenant(a.tenantID, (em) =>
    em.findOneOrFail(VideoMatchRow, { id: matchId as never }),
  );
  // A GPU job reads only a face-blurred copy made in Doha first (blur.ts, ADR 0073 phase B): find
  // or start the blur before anything is reserved; the job is held until the copy is ready.
  let blur: Awaited<ReturnType<typeof blurForGpuJob>> | null = null;
  if (runner.name === CLOUDRUN_GPU) {
    if (!match.fileId) throw APIError.failedPrecondition("Upload the video first");
    blur = await blurForGpuJob(
      a,
      { ownerId: match.id, fileId: match.fileId },
      match.durationS ?? null,
    );
  }
  // The consent gate (V3): who this job may identify, read server-side now and kept on the job.
  const consent = await rosterConsent(a, fixture.roster);
  const consentReadAt = new Date();
  const jobId = newPublicId("videoJob");
  // The fake runner is never metered (allowance.ts `allowanceFor`); every other runner reserves.
  const allowance = allowanceFor(runner.name);
  await allowance.reserve(a, jobId, allowanceMinutes(match.durationS));
  const job = await inTenant(a.tenantID, async (em) => {
    if (opts.firstJob) {
      // The upload's start (two requests at once, two keys): one match's first job is created
      // once. The second waits here, then finds the first's row and creates nothing.
      await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
        `video-match-start:${matchId}`,
      ]);
      if ((await em.count(VideoJobRow, { matchId, kind: "match" })) > 0)
        throw APIError.aborted(ANALYSIS_ALREADY_STARTED);
    }
    if (remote) {
      // Two starts at once can't both pass the cap: one academy's remote inserts are serialised.
      await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
        `video-batch-open:${a.tenantID}`,
      ]);
      if ((await openRemoteJobs(em)) >= MAX_OPEN_BATCH_JOBS) return null;
    }
    const m = await em.findOneOrFail(VideoMatchRow, { id: matchId as never });
    const j = em.create(VideoJobRow, {
      id: jobId,
      tenantId: a.tenantID as never,
      matchId: m.id,
      kind: "match",
      ownerId: m.id,
      // Metered per footage minute (kind-jobs-rules.ts); the analysed length replaces it at ingest.
      footageSeconds: footageSecondsOf(m.durationS),
      footageMinutes: footageMinutesFor("match", runner.name, m.durationS),
      stage: "frames",
      // A remote job waits for its machine until the worker's signed `start`.
      status: remote ? "queued" : "running",
      attempts: remote ? 0 : 1,
      runner: runner.name,
      gpuSeconds: 0,
      credits: 0,
      errorCode: null,
      createdAt: new Date(),
      startedAt: remote ? null : new Date(),
      finishedAt: null,
      externalId: null,
      startedBy: a.userID as never,
      deadlineAt: null,
      workerSpec: null,
      rosterSnapshot: null,
      outputsClearedAt: null,
      blurId: blur ? blur.id : null,
      blurVersion: blur ? blur.blurVersion : null,
      consentRecord: consent,
      consentReadAt,
    });
    m.status = "processing";
    await em.flush();
    return {
      id: j.id,
      match: {
        id: m.id,
        fileId: m.fileId ?? null,
        objectKey: m.objectKey ?? null,
        durationS: m.durationS ?? null,
        sportKey: m.sportKey,
        teamSide: m.teamSide,
      },
    };
  }).catch(async (e: unknown) => {
    // Nothing was created (another start won, or the insert failed): the reservation goes back.
    await allowance.release(a, jobId, "cancelled").catch(() => undefined);
    throw e;
  });
  if (!job) {
    await allowance.release(a, jobId, "cancelled").catch(() => undefined);
    throw tooManyOpenJobs();
  }
  let spec: VideoJobSpec | null = null;
  let outcome: Awaited<ReturnType<VideoJobRunner["run"]>>;
  try {
    spec = await jobSpecFor(a, job.id, job.match, fixture, runner, consent);
    if (runner.needsLocalVideo) {
      if (!job.match.fileId) throw APIError.failedPrecondition("Upload the video first");
      const staged = await files.stageMatchVideo(
        { ownerId: job.match.id, fileId: job.match.fileId },
        { authData: a },
      );
      spec.videoPath = staged.path;
    }
    if (blur && !blurReady(blur)) {
      // Held on its blur: the spec and roster are stored now; blur.ts runs the execution once the
      // blurred copy is ready (or fails the job when the blur fails).
      await recordHeld(
        a.tenantID,
        job.id,
        spec,
        fixture.roster.map((r) => ({ athleteId: r.athleteId, jersey: r.jersey })),
      );
      return job.id;
    }
    // A runner that answers later in-process (the local worker) settles or releases here; the
    // remote runners' results come through batch-runner.ts, which does the same.
    outcome = await runner.run(remote ? { ...spec, tenantId: a.tenantID } : spec, {
      done: async (result) => {
        try {
          await ingestResult(a, job.id, result, fixture);
        } catch (e) {
          await allowance.release(a, job.id, "failed").catch(() => undefined);
          throw e;
        }
        await allowance.settle(a, job.id);
      },
      failed: async (errorCode) => {
        await failJob(a.tenantID, job.id, errorCode);
        await allowance.release(a, job.id, "failed").catch(() => undefined);
      },
    });
  } catch (e) {
    await failJob(a.tenantID, job.id, "runner_failed");
    await allowance.release(a, job.id, "failed").catch(() => undefined);
    throw e;
  }
  if (outcome.kind === "done") {
    try {
      await ingestResult(a, job.id, outcome.result, fixture);
    } catch (e) {
      await allowance.release(a, job.id, "failed").catch(() => undefined);
      throw e;
    }
    await allowance.settle(a, job.id);
  } else if (remote && spec) {
    // The worker gets this spec at its signed `start` (worker_spec): the sport's thresholds, the
    // calibration in metres, the squad's numbers; never an athlete id, a name or the academy.
    await recordSubmission(
      a.tenantID,
      job.id,
      outcome.externalId,
      spec,
      fixture.roster.map((r) => ({ athleteId: r.athleteId, jersey: r.jersey })),
    );
  }
  return job.id;
}

async function failJob(tenantId: string, jobId: string, errorCode: string) {
  const moved = await inTenant(tenantId, async (em) => {
    const j = await em.findOne(VideoJobRow, { id: jobId as never });
    if (!j) return null;
    const wasOpen = j.status === "queued" || j.status === "running";
    j.status = "failed";
    j.errorCode = errorCode;
    j.finishedAt = new Date();
    const m = await em.findOne(VideoMatchRow, { id: j.matchId as never });
    if (m && m.status === "processing") m.status = "failed";
    await em.flush();
    return wasOpen && m
      ? {
          matchId: m.id as string,
          fixtureId: m.fixtureId as string,
          startedBy: j.startedBy ?? null,
        }
      : null;
  });
  // The coach is told once the failure is stored (best effort; the dedupe key covers a replay).
  if (moved)
    await noticeCoach(
      {
        ...authAs({
          tenantID: tenantId,
          ...(moved.startedBy ? { userID: moved.startedBy } : {}),
          name: "Video analysis",
        }),
        tenantID: tenantId,
      },
      { jobId, outcome: "failed", ...moved },
    );
}

/**
 * Load one job's result: validate against the shared schema (a field outside it — a face, an
 * athlete id — makes it invalid), then replace the match's tracks, events and metrics and suggest
 * identities among consented roster athletes. The job is paid for by its Video Analytics
 * reservation (allowance.ts), settled by the caller once this returns; its GPU seconds are kept on
 * the job for cost tracking, never turned into Sidekick credits.
 */
export async function ingestResult(
  a: Caller,
  jobId: string,
  raw: unknown,
  fixture: CoachedFixture,
): Promise<void> {
  const job = await inTenant(a.tenantID, (em) => em.findOne(VideoJobRow, { id: jobId as never }));
  if (!job) throw APIError.notFound("job not found");
  if (job.status !== "running")
    throw APIError.failedPrecondition("This job is not waiting for a result");
  const parsed = parseVideoResult(raw);
  if (!parsed.ok) {
    warn("video: invalid job result", { job: jobId, error: parsed.error });
    await failJob(a.tenantID, jobId, "invalid_result");
    throw APIError.invalidArgument(`invalid result: ${parsed.error}`);
  }
  const r: VideoResultV1 = parsed.result;
  // Player stats only while their flag is on: otherwise the new metrics and every heat map are
  // dropped here, so nothing of them is stored, shown or sent to development.
  const statsOn = await playerStatsOn(a);
  const keptMetrics = statsOn
    ? r.metrics
    : r.metrics.filter((x) => !VIDEO_PLAYER_STATS_METRICS.includes(x.metric));
  const heatmaps = statsOn ? (r.heatmaps ?? []) : [];
  // Match data (`video.analysis.matchData`, ACA-2829): a pass's receiver and end point, every event's
  // side and period, press, set pieces, periods and the numbers per period. Off: dropped here.
  const matchOn = await matchDataOn(a);
  // Sampled positions only while `video.studioMoment` is on: otherwise dropped here, never stored.
  const paths = (await studioMomentOn(a)) ? (r.paths ?? []) : [];
  // V3: a shirt number is kept, and a suggestion made, only for an athlete the job's consent
  // snapshot lets it identify AND who is still consented now (a withdrawal since the job started
  // stops it; a job with no snapshot identifies nobody). Every other track of ours stays anonymous.
  const consentedNow = await consentedAthletes(
    a,
    fixture.roster.map((x) => x.athleteId),
  );
  const byNumber = identifiableByNumber(
    parseConsentSnapshot(job.consentRecord),
    fixture.roster,
    consentedNow,
  );

  const fixtureId = await inTenant(a.tenantID, async (em) => {
    const m = await em.findOneOrFail(VideoMatchRow, { id: job.matchId as never });
    await em.nativeDelete(VideoTrackIdentityRow, { matchId: m.id as never });
    await em.nativeDelete(VideoEventRow, { matchId: m.id as never });
    await em.nativeDelete(VideoPlayerMetricRow, { matchId: m.id as never });
    await em.nativeDelete(VideoTrackHeatmapRow, { matchId: m.id as never });
    await em.nativeDelete(VideoTrackPathRow, { matchId: m.id as never });
    // The numbers per period belong to this run's tracks; the periods are replaced when match data
    // is on (a coach's marks come back in the result: the worker was told them), a detected one
    // never outlives its run.
    await em.nativeDelete(VideoPeriodMetricRow, { matchId: m.id });
    await em.nativeDelete(
      VideoMatchPeriodRow,
      matchOn ? { matchId: m.id } : { matchId: m.id, source: "detected" },
    );
    // A tagged moment keeps its time but loses its track: the new run numbers its tracks afresh.
    await em.nativeUpdate(VideoTagMarkRow, { matchId: m.id }, { trackId: null });
    // DPIA section 6: opponents, referees and unsided tracks are not academy members and gave no
    // consent. They stay anonymous tracks: no shirt number, no per-player numbers, and no event
    // tied to them (team-level shape only). Only our side's tracks keep metrics, and a number only
    // when it names a consented player (V3: no name/number mapping for anyone else).
    const oursIds = new Set(r.tracks.filter((t) => isOurs(m, t)).map((t) => t.trackId));
    for (const t of r.tracks) {
      const ours = oursIds.has(t.trackId);
      const number = ours ? keptShirtNumber(t.shirtNumber, byNumber) : null;
      em.create(VideoTrackIdentityRow, {
        id: newPublicId("videoTrackIdentity"),
        tenantId: a.tenantID as never,
        matchId: m.id,
        trackId: t.trackId,
        teamSide: t.teamSide,
        role: t.role,
        shirtNumber: number,
        numberConfidence: number !== null ? t.shirtNumberConfidence : 0,
        avgXM: t.avgXM,
        avgYM: t.avgYM,
        athleteId: null,
        suggestedAthleteId: number !== null ? (byNumber.get(number) ?? null) : null,
        confirmedBy: null,
        confirmedAt: null,
      });
    }
    for (const e of r.events)
      em.create(VideoEventRow, {
        id: newPublicId("videoEvent"),
        tenantId: a.tenantID as never,
        matchId: m.id,
        jobId: jobId as never,
        kind: e.kind,
        tMs: e.tMs,
        trackId: e.trackId !== null && oursIds.has(e.trackId) ? e.trackId : null,
        xM: e.xM,
        yM: e.yM,
        // A goal or save is a guess until the coach confirms it: capped below the family floor
        // here too, whatever the worker sent (goals-saves.ts).
        confidence: videoDetectedConfidence(e.kind, e.confidence),
        source: "detected",
        editedBy: null,
        editedAt: null,
        removedAt: null,
        removedBy: null,
        // The receiver only between two of our tracks; an opponent has no track and no receiver.
        ...eventExtras(e, oursIds, matchOn),
      });
    for (const p of storedPeriods(r.periods, matchOn))
      em.create(VideoMatchPeriodRow, {
        id: newPublicId("videoMatchPeriod"),
        tenantId: a.tenantID,
        matchId: m.id,
        idx: p.idx,
        startMs: p.startMs,
        endMs: p.endMs,
        source: p.source,
        confidence: p.confidence,
        setBy: null,
        setAt: null,
      });
    for (const x of keptPeriodMetrics(r, oursIds, matchOn))
      em.create(VideoPeriodMetricRow, {
        id: newPublicId("videoPeriodMetric"),
        tenantId: a.tenantID,
        matchId: m.id,
        jobId,
        trackId: x.trackId,
        period: x.period,
        metric: x.metric,
        value: x.value,
        // A press count is a guess like the press events it counts.
        confidence: videoDetectedConfidence(
          x.metric === "presses" ? "press" : x.metric,
          x.confidence,
        ),
      });
    // Heat maps are per-player numbers: our side's tracks only, like the metrics below.
    for (const h of heatmaps.filter((y) => oursIds.has(y.trackId)))
      em.create(VideoTrackHeatmapRow, {
        id: newPublicId("videoHeatmap"),
        tenantId: a.tenantID,
        matchId: m.id,
        jobId,
        trackId: h.trackId,
        cols: h.cols,
        rows: h.rows,
        cells: h.cells,
      });
    // Position paths are per-player numbers too (finding #27): our side's tracks and the ball
    // only; an opponent or a referee keeps no path. After review, an unlinked track of ours loses
    // its path as well (`excludeUnlinked`).
    for (const p of paths.filter((y) => y.trackId === BALL_TRACK || oursIds.has(y.trackId)))
      em.create(VideoTrackPathRow, {
        id: newPublicId("videoTrackPath"),
        tenantId: a.tenantID,
        matchId: m.id,
        jobId,
        trackId: p.trackId,
        stepMs: p.stepMs,
        xy: [...p.xy],
      });
    for (const x of keptMetrics.filter((y) => oursIds.has(y.trackId)))
      em.create(VideoPlayerMetricRow, {
        id: newPublicId("videoMetric"),
        tenantId: a.tenantID,
        matchId: m.id,
        jobId,
        trackId: x.trackId,
        athleteId: null,
        metric: x.metric,
        value: x.value,
        confidence: videoDetectedConfidence(x.metric, x.confidence),
      });
    m.durationS = r.durationS;
    m.pitchLengthM = r.pitch.lengthM;
    m.pitchWidthM = r.pitch.widthM;
    m.status = "review";
    const j = await em.findOneOrFail(VideoJobRow, { id: jobId as never });
    j.status = "succeeded";
    j.stage = "metrics";
    j.gpuSeconds = r.gpuSeconds;
    // Paid in videos (the reservation), not credits: 0 for every job since the allowance wiring.
    j.credits = 0;
    // The footage the run analysed, metered by the catalogue's rule (kind-jobs-rules.ts).
    j.footageSeconds = footageSecondsOf(r.durationS);
    j.footageMinutes = footageMinutesFor("match", j.runner, r.durationS);
    j.finishedAt = new Date();
    await em.flush();
    return m.fixtureId as string;
  });
  // Ready for review: the coach who started it is told (best effort, once per job).
  await noticeCoach(a, {
    jobId,
    matchId: job.matchId as string,
    fixtureId,
    outcome: "ready",
    startedBy: job.startedBy ?? null,
  });
  // The data platform (ADR 0080, flag on): search entries, and a fake match's shared windows.
  if (job.matchId) await trackingAfterResult(a, String(job.matchId));
}

/**
 * Record a GPU job held on its blur (spec and roster snapshot only): no execution and no deadline
 * yet; blur.ts `settleHeldGpuJobs` sets both when it runs the job.
 */
export async function recordHeld(
  tenantId: string,
  jobId: string,
  spec: VideoJobSpec,
  roster: RosterSnapshot,
): Promise<void> {
  await inTenant(tenantId, async (em) => {
    const j = await em.findOneOrFail(VideoJobRow, { id: jobId });
    j.workerSpec = workerSpecOf(spec);
    j.rosterSnapshot = roster;
    await em.flush();
  });
}

/** Record a submitted batch job (external id, deadline, spec, roster snapshot). */
export async function recordSubmission(
  tenantId: string,
  jobId: string,
  externalId: string,
  spec: VideoJobSpec,
  roster: RosterSnapshot,
  now = new Date(),
): Promise<void> {
  await inTenant(tenantId, async (em) => {
    const j = await em.findOneOrFail(VideoJobRow, { id: jobId as never });
    j.externalId = externalId;
    j.deadlineAt = deadlineFor(now, spec.durationS);
    j.workerSpec = workerSpecOf(spec);
    j.rosterSnapshot = roster;
    await em.flush();
  });
}

// --- identities -------------------------------------------------------------------------------

/** Link (or unlink) a track; its metric rows carry the athlete while linked. */
export async function linkTrack(
  em: Em,
  t: VideoTrackIdentity,
  athleteId: string | null,
  by: string | null,
): Promise<void> {
  t.athleteId = athleteId as never;
  t.confirmedBy = (athleteId ? by : null) as never;
  t.confirmedAt = athleteId ? new Date() : null;
  await em.nativeUpdate(
    VideoPlayerMetricRow,
    { matchId: t.matchId as never, trackId: t.trackId },
    { athleteId: athleteId as never },
  );
}

/**
 * Match data about a track that is no longer anyone's to measure or name (excluded at approval, or its
 * athlete's consent withdrawn): its numbers per period are deleted, a pass to it loses its receiver (the
 * pass itself stays: the ball went somewhere, to nobody now), and a tagged moment loses the track.
 */
export async function forgetTracks(
  em: Em,
  matchId: VideoMatch["id"],
  trackIds: readonly string[],
): Promise<void> {
  if (!trackIds.length) return;
  await em.nativeDelete(VideoPeriodMetricRow, {
    matchId,
    trackId: { $in: [...trackIds] },
  });
  await em.nativeUpdate(
    VideoEventRow,
    { matchId, receiverTrackId: { $in: [...trackIds] } },
    { receiverTrackId: null },
  );
  await em.nativeUpdate(
    VideoTagMarkRow,
    { matchId, trackId: { $in: [...trackIds] } },
    { trackId: null },
  );
  // The data platform (ADR 0080): windows, edges, network numbers and search entries of the track
  // go, and the tracking file is marked to be rewritten without it (tracking-store.ts).
  await forgetPlatformTracks(em, String(matchId), trackIds);
}

/**
 * Review is over (approval): every track of our side that is not linked to a consented athlete is
 * kept only as "excluded" — no shirt number, no suggestion, no per-player numbers, heat map or
 * position path, and no event tied to it (DPIA section 6, finding #27: a non-consented child's
 * track lives only for the length of the job). The ball's path stays (no person).
 * Run after the approval's consent check has unlinked anyone whose consent ended. Returns how many
 * tracks were excluded.
 */
export async function excludeUnlinked(em: Em, m: VideoMatch): Promise<number> {
  const tracks = await em.find(VideoTrackIdentityRow, { matchId: m.id as never });
  const excluded = tracks.filter((t) => !t.athleteId);
  if (!excluded.length) return 0;
  const ids = excluded.map((t) => t.trackId);
  await em.nativeDelete(VideoPlayerMetricRow, { matchId: m.id as never, trackId: { $in: ids } });
  await em.nativeDelete(VideoTrackHeatmapRow, { matchId: m.id as never, trackId: { $in: ids } });
  await em.nativeDelete(VideoTrackPathRow, { matchId: m.id as never, trackId: { $in: ids } });
  await em.nativeUpdate(
    VideoEventRow,
    { matchId: m.id as never, trackId: { $in: ids } },
    { trackId: null },
  );
  await forgetTracks(em, m.id, ids);
  for (const t of excluded) {
    t.shirtNumber = null;
    t.numberConfidence = 0;
    t.suggestedAthleteId = null;
  }
  await em.flush();
  return excluded.length;
}

/**
 * A consent withdrawal: every track linked (or suggested) to the athlete is unlinked and becomes
 * an anonymous track (DPIA section 6 and 12): its per-player numbers, heat map and position path
 * are deleted, its events are no longer tied to it, and its shirt number is cleared (the number
 * is what tells a coach who it was). Returns how many linked tracks were unlinked; a redelivery
 * finds nothing and returns 0.
 */
export async function unlinkAthlete(em: Em, athleteId: string): Promise<number> {
  const linked = await em.find(VideoTrackIdentityRow, { athleteId: athleteId as never });
  const suggested = await em.find(VideoTrackIdentityRow, {
    suggestedAthleteId: athleteId as never,
    athleteId: null,
  });
  for (const t of [...linked, ...suggested]) {
    const track = { matchId: t.matchId as never, trackId: t.trackId };
    await em.nativeDelete(VideoPlayerMetricRow, track);
    await em.nativeDelete(VideoTrackHeatmapRow, track);
    await em.nativeDelete(VideoTrackPathRow, track);
    await em.nativeUpdate(VideoEventRow, track, { trackId: null });
    await forgetTracks(em, t.matchId, [t.trackId]);
    t.athleteId = null;
    t.confirmedBy = null;
    t.confirmedAt = null;
    t.suggestedAthleteId = null;
    t.shirtNumber = null;
    t.numberConfidence = 0;
  }
  // A linked track may carry someone else's suggestion of this athlete; none is left behind.
  await em.nativeUpdate(
    VideoTrackIdentityRow,
    { suggestedAthleteId: athleteId as never },
    { suggestedAthleteId: null },
  );
  // The data platform (ADR 0080): every aggregate row and search entry naming them goes now.
  await forgetPlatformAthlete(em, athleteId);
  await em.flush();
  return linked.length;
}
