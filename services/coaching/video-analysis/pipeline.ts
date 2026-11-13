import {
  parseVideoResult,
  VIDEO_FAMILY_CONFIDENCE,
  videoConfident,
  type VideoResultV1,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { ai } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { consentedAthletes, type CoachedFixture } from "./access";
import {
  VideoEventRow,
  VideoJobRow,
  VideoMatchRow,
  VideoPlayerMetricRow,
  VideoTrackIdentityRow,
  type RosterSnapshot,
  type VideoJob,
  type VideoMatch,
  type VideoPlayerMetric,
  type VideoTrackIdentity,
} from "./entities";
import { getOrm } from "./orm";
import {
  allowanceMinutes,
  VIDEO_ALLOWANCE_MISSING,
  videoAllowance,
  videoAllowanceRegistered,
} from "./allowance";
import { deadlineFor, workerSpecOf } from "./batch-plan";
import type { VideoJobRunner, VideoJobSpec } from "./runner";
import type {
  VideoIdentitiesWire,
  VideoIdentityWire,
  VideoJobWire,
  VideoMatchWire,
  VideoMetricWire,
} from "./wire";

/*
 * The per-match pipeline (ADR 0041 rule 1): start a job through the runner seam, load and
 * validate its result (`VideoResultV1`, the shared schema), meter its GPU seconds into credits,
 * store tracks / events / metrics, and suggest identities by shirt number among CONSENTED roster
 * athletes only (a coach confirms; nothing is linked automatically). Every write runs inside
 * `withTenant` for the caller's academy; service calls run outside the transaction.
 */

type Caller = AuthData & { tenantID: string };
type Em = EntityManager;

export const RAW_RETENTION_MS = 30 * 86_400_000;
/** GPU jobs one academy may have queued or running at once (the batch runner's cost cap). */
export const MAX_OPEN_BATCH_JOBS = 2;
const openBatchJobs = (em: Em) =>
  em.count(VideoJobRow, { runner: "batch", status: { $in: ["queued", "running"] } });
const tooManyOpenJobs = () =>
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
  return em.findOne(VideoJobRow, { matchId: matchId as never }, { orderBy: { createdAt: "desc" } });
}

export async function matchWire(em: Em, m: VideoMatch): Promise<VideoMatchWire> {
  const job = await latestJob(em, m.id);
  const ids = await em.find(VideoTrackIdentityRow, { matchId: m.id as never });
  const ours = ids.filter((t) => t.teamSide === m.teamSide && t.role !== "referee");
  const perMinute =
    job && job.status === "succeeded" && m.durationS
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
    creditsPerMatchMinute: perMinute,
    counts: {
      tracks: ours.length,
      identified: ours.filter((t) => t.athleteId).length,
      toConfirm: ours.filter((t) => !t.athleteId && t.suggestedAthleteId).length,
    },
    confidenceThreshold: VIDEO_FAMILY_CONFIDENCE,
  };
}

export async function identitiesWire(
  em: Em,
  m: VideoMatch,
  fixture: CoachedFixture,
  consented: Set<string>,
): Promise<VideoIdentitiesWire> {
  const names = new Map(fixture.roster.map((r) => [r.athleteId, r.name]));
  const ids = await em.find(
    VideoTrackIdentityRow,
    { matchId: m.id as never },
    { orderBy: { trackId: "asc" } },
  );
  const metrics = await em.find(VideoPlayerMetricRow, { matchId: m.id as never });
  const byTrack = new Map<string, VideoPlayerMetric[]>();
  for (const x of metrics) byTrack.set(x.trackId, [...(byTrack.get(x.trackId) ?? []), x]);
  const identities: VideoIdentityWire[] = ids
    .map((t) => ({
      trackId: t.trackId,
      teamSide: t.teamSide,
      role: t.role,
      shirtNumber: t.shirtNumber ?? null,
      numberConfidence: t.numberConfidence,
      avgXM: t.avgXM,
      avgYM: t.avgYM,
      ours: t.teamSide === m.teamSide && t.role !== "referee",
      athleteId: t.athleteId ?? null,
      athleteName: t.athleteId ? (names.get(t.athleteId) ?? null) : null,
      suggestedAthleteId: t.suggestedAthleteId ?? null,
      suggestedName: t.suggestedAthleteId ? (names.get(t.suggestedAthleteId) ?? null) : null,
      confirmed: !!t.athleteId && !!t.confirmedAt,
      metrics: (byTrack.get(t.trackId) ?? []).map(metricWire),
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
  };
}

const trackOrder = (a: string, b: string) => Number(a.slice(1)) - Number(b.slice(1));

// --- the workflow -----------------------------------------------------------------------------

/**
 * Create the job and run it (the local fake answers at once; the batch runner submits and the
 * result arrives through the worker's signed callback or the poll, batch-runner.ts). The runner was
 * chosen before. The Video Analytics allowance is reserved first (allowance.ts): refused, nothing
 * is created; a runner error releases it; a loaded result settles it.
 */
export async function startWorkflow(
  a: Caller,
  matchId: string,
  fixture: CoachedFixture,
  runner: VideoJobRunner,
): Promise<string> {
  const batch = runner.name === "batch";
  if (batch) {
    // Fail closed twice over (runnerFor checks too): GPU time is real money.
    if (!videoAllowanceRegistered()) throw APIError.failedPrecondition(VIDEO_ALLOWANCE_MISSING);
    // A quick refusal before anything is reserved; the count that holds is the locked one below.
    if ((await inTenant(a.tenantID, openBatchJobs)) >= MAX_OPEN_BATCH_JOBS) throw tooManyOpenJobs();
  }
  const match = await inTenant(a.tenantID, (em) =>
    em.findOneOrFail(VideoMatchRow, { id: matchId as never }),
  );
  const jobId = newPublicId("videoJob");
  await videoAllowance().reserve(a, jobId, allowanceMinutes(match.durationS));
  const job = await inTenant(a.tenantID, async (em) => {
    if (batch) {
      // Two starts at once can't both pass the cap: one academy's batch inserts are serialised.
      await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
        `video-batch-open:${a.tenantID}`,
      ]);
      if ((await openBatchJobs(em)) >= MAX_OPEN_BATCH_JOBS) return null;
    }
    const m = await em.findOneOrFail(VideoMatchRow, { id: matchId as never });
    const j = em.create(VideoJobRow, {
      id: jobId,
      tenantId: a.tenantID as never,
      matchId: m.id,
      stage: "frames",
      // A batch job waits for a GPU until the worker's signed `start`.
      status: batch ? "queued" : "running",
      attempts: batch ? 0 : 1,
      runner: runner.name,
      gpuSeconds: 0,
      credits: 0,
      errorCode: null,
      createdAt: new Date(),
      startedAt: batch ? null : new Date(),
      finishedAt: null,
      externalId: null,
      startedBy: a.userID as never,
      deadlineAt: null,
      workerSpec: null,
      rosterSnapshot: null,
      outputsClearedAt: null,
    });
    m.status = "processing";
    await em.flush();
    return { id: j.id, objectKey: m.objectKey ?? "", durationS: m.durationS ?? null };
  });
  if (!job) {
    await videoAllowance()
      .release(a, jobId, "cancelled")
      .catch(() => undefined);
    throw tooManyOpenJobs();
  }
  const spec: VideoJobSpec = {
    jobId: job.id,
    objectKey: job.objectKey,
    durationS: job.durationS,
    analysisFps: 5,
    pitch: { lengthM: 60, widthM: 40 },
    detector: "fake",
  };
  let outcome: Awaited<ReturnType<VideoJobRunner["run"]>>;
  try {
    outcome = await runner.run(batch ? { ...spec, tenantId: a.tenantID } : spec);
  } catch (e) {
    await failJob(a.tenantID, job.id, "runner_failed");
    await videoAllowance()
      .release(a, job.id, "failed")
      .catch(() => undefined);
    throw e;
  }
  if (outcome.kind === "done") {
    try {
      await ingestResult(a, job.id, outcome.result, fixture);
    } catch (e) {
      await videoAllowance()
        .release(a, job.id, "failed")
        .catch(() => undefined);
      throw e;
    }
    await videoAllowance().settle(a, job.id);
  } else {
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
  await inTenant(tenantId, async (em) => {
    const j = await em.findOne(VideoJobRow, { id: jobId as never });
    if (!j) return;
    j.status = "failed";
    j.errorCode = errorCode;
    j.finishedAt = new Date();
    const m = await em.findOne(VideoMatchRow, { id: j.matchId as never });
    if (m && m.status === "processing") m.status = "failed";
    await em.flush();
  });
}

/**
 * Load one job's result: validate against the shared schema (a field outside it — a face, an
 * athlete id — makes it invalid), meter its GPU seconds (once per job), then replace the match's
 * tracks, events and metrics and suggest identities among consented roster athletes.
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
  let credits = 0;
  try {
    const metered = await ai.meterExternal(
      {
        capability: "video.analysis",
        provider: job.runner === "fake" ? "gpu-fake" : "gpu-batch",
        refId: jobId,
        gpuSeconds: r.gpuSeconds,
      },
      { authData: a },
    );
    credits = metered.credits;
  } catch (e) {
    await failJob(a.tenantID, jobId, "not_metered");
    throw e;
  }
  // Suggestions only among consented roster athletes, by the shirt number our side wears.
  const consented = await consentedAthletes(
    a,
    fixture.roster.map((x) => x.athleteId),
  );
  const byNumber = new Map<number, string>();
  for (const x of fixture.roster)
    if (x.jersey !== null && consented.has(x.athleteId)) byNumber.set(x.jersey, x.athleteId);

  await inTenant(a.tenantID, async (em) => {
    const m = await em.findOneOrFail(VideoMatchRow, { id: job.matchId as never });
    await em.nativeDelete(VideoTrackIdentityRow, { matchId: m.id as never });
    await em.nativeDelete(VideoEventRow, { matchId: m.id as never });
    await em.nativeDelete(VideoPlayerMetricRow, { matchId: m.id as never });
    for (const t of r.tracks) {
      const ours = t.teamSide === m.teamSide && t.role !== "referee";
      em.create(VideoTrackIdentityRow, {
        id: newPublicId("videoTrackIdentity"),
        tenantId: a.tenantID as never,
        matchId: m.id,
        trackId: t.trackId,
        teamSide: t.teamSide,
        role: t.role,
        shirtNumber: t.shirtNumber,
        numberConfidence: t.shirtNumberConfidence,
        avgXM: t.avgXM,
        avgYM: t.avgYM,
        athleteId: null,
        suggestedAthleteId:
          ours && t.shirtNumber !== null ? ((byNumber.get(t.shirtNumber) ?? null) as never) : null,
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
        trackId: e.trackId,
        xM: e.xM,
        yM: e.yM,
        confidence: e.confidence,
      });
    for (const x of r.metrics)
      em.create(VideoPlayerMetricRow, {
        id: newPublicId("videoMetric"),
        tenantId: a.tenantID as never,
        matchId: m.id,
        jobId: jobId as never,
        trackId: x.trackId,
        athleteId: null,
        metric: x.metric,
        value: x.value,
        confidence: x.confidence,
      });
    m.durationS = r.durationS;
    m.pitchLengthM = r.pitch.lengthM;
    m.pitchWidthM = r.pitch.widthM;
    m.status = "review";
    const j = await em.findOneOrFail(VideoJobRow, { id: jobId as never });
    j.status = "succeeded";
    j.stage = "metrics";
    j.gpuSeconds = r.gpuSeconds;
    j.credits = credits;
    j.finishedAt = new Date();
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
 * A consent withdrawal: every track linked (or suggested) to the athlete is unlinked and the
 * linked tracks' derived metrics are deleted. Returns how many tracks were unlinked.
 */
export async function unlinkAthlete(em: Em, athleteId: string): Promise<number> {
  const linked = await em.find(VideoTrackIdentityRow, { athleteId: athleteId as never });
  for (const t of linked) {
    await em.nativeDelete(VideoPlayerMetricRow, {
      matchId: t.matchId as never,
      trackId: t.trackId,
    });
    t.athleteId = null;
    t.confirmedBy = null;
    t.confirmedAt = null;
  }
  await em.nativeUpdate(
    VideoTrackIdentityRow,
    { suggestedAthleteId: athleteId as never },
    { suggestedAthleteId: null },
  );
  await em.flush();
  return linked.length;
}
