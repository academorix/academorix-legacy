import {
  checkHighlightResult,
  HighlightJobSpecV1,
  parseVideoResult,
  planHighlightClips,
  TRIAL_VIDEO_RETENTION_DEFAULT_DAYS,
  TRIAL_VIDEO_RETENTION_MAX_DAYS,
  TRIAL_VIDEO_RETENTION_MIN_DAYS,
  trialKeepTracks,
  trialVideoConsentPurges,
  trialVideoPurgeAt,
  trialVideoRetentionDays,
  trialVideoStats,
  type TrialVideoOutcome,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError, ErrCode } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { ai, config, files, people } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { academyRootOf, can } from "#lib/authz";
import { authAs } from "#lib/synthetic-auth";
import { runnerChoice, NOT_FOUND } from "../../match_analysis/services/access.service";
import {
  recordAudit,
  recordSystemAudit,
} from "../../video_analysis/functions/audit-publish.function";
import { workerSpecOf } from "../../match_analysis/functions/batch-plan.function";
import { purgeBlursOf } from "../../blur/services/blur.service";
import { purgeTrialSessionsShowing } from "../../consent/functions/consent-purge.function";
import { trialPurgeChanges } from "../../consent/functions/consent-purge-rules.function";
import {
  trialAnalysisRefusal,
  trialConsentSnapshot,
} from "../../consent/functions/consent-snapshot.function";
import { VideoJobRow } from "../../../database/entities/entities";
import { clipRunnerFor } from "../../highlights/services/highlight-runner.service";
import { submitCloudRunKindJob } from "../../kind/services/kind-jobs.service";
import { getOrm } from "../../../database/orm";
import { RAW_RETENTION_MS } from "../../match_analysis/services/pipeline.service";
import { placeOf, placesOf } from "../../video_analysis/functions/processed-in-reads.function";
import {
  farthestProcessedIn,
  type ProcessedIn,
} from "../../video_analysis/functions/processing-place.function";
import {
  CloudRunJobRunner,
  runnerFor,
  type VideoJobSpec,
} from "../../match_analysis/services/runner.service";
import {
  choiceGates,
  CLOUDRUN,
  cloudRunRunnerOfRow,
  isCloudRunRunner,
} from "../../match_analysis/functions/runner-choice.function";
import { isSampleResult } from "../../sample/functions/sample-result.function";
import {
  TrialAssessmentRow,
  TrialClipRow,
  TrialVideoMetricRow,
  TrialVideoSessionRow,
  TrialVideoSettingsRow,
  TrialVideoTrackRow,
  type TrialAssessment,
  type TrialClip,
  type TrialMoment,
  type TrialVideoMetric,
  type TrialVideoSession,
  type TrialVideoTrack,
} from "../functions/trial-entities.function";
import type {
  TrialAssessCutWire,
  TrialClipPlayWire,
  TrialistLookupWire,
  TrialistVideoWire,
  TrialVideoSessionWire,
  TrialVideoSettingsWire,
  TrialVideoSlotWire,
} from "../../video_analysis/functions/trial-wire.function";

/*
 * Trial-day assessment from video (AI scope wave 2, `video.trialDay`, off everywhere, on top of
 * `video.analysis`; DPIA video §15). The rules:
 *
 * 1. Who: `registrations.review` at the trial's team — people's answer (`trialVideoContext` as
 *    the caller); anyone else, and every id they don't reach, gets not_found.
 * 2. Consent decides who exists: a trialist is linked to a track, measured or clipped only with a
 *    valid video consent recorded on the trial registration (the guardian's; an adult trialist's
 *    own). Without it they stay an anonymous, blurred track: no clips, no stats. Re-checked at
 *    linking, cutting, every read and every play. A session's video is analysed only when at
 *    least one live trialist has that consent (V3, consent-snapshot.ts), read server-side when the
 *    upload completes and kept on the analysis job.
 * 3. A trialist's clip shows that trialist only (`trialKeepTracks`): every other trialist, coach
 *    and passer-by is blurred by the clip step; `checkHighlightResult` refuses a result that left
 *    anyone else visible (nothing is stored).
 * 4. Retention: the raw video is purged 30 days after upload; a trialist's clips and stats are
 *    deleted when the trial closes without joining plus the academy's retention (default 30
 *    days), 90 days after the session when nobody decided, a year after when they joined
 *    (`trialVideoPurgeAt`); at once on a consent refusal or withdrawal, which also removes the
 *    face-blurred copies of every session that can show the trialist and cancels its open trial
 *    jobs (consent-purge.ts `purgeTrialSessionsShowing`). A consent asked again
 *    (an older consent text, ACA-2125) blurs and unlinks in every view but deletes nothing: only
 *    an explicit refusal or withdrawal, or the retention date, deletes. A session with nothing
 *    left is deleted.
 * 5. Only open models in our own jobs: the CPU job in Doha on the footage, a GPU job in the EU
 *    only on a copy face-blurred in Doha first (the local fake before the DPIA is signed); no
 *    outside AI provider sees the footage; no Claude step here.
 */

export const TRIAL_DAY_FLAG = "video.trialDay";
const PURPOSE = "trial_clip";
const SYSTEM = "Trial-day video";
const LIVE = ["cutting", "ready"] as const;
const EMPTY_SESSION_MS = 30 * 86_400_000;

type Caller = AuthData & { tenantID: string };
type Em = EntityManager;
type Ctx = Awaited<ReturnType<typeof people.trialVideoContext>>;
type Candidate = Ctx["candidates"][number];

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const inTenant = async <T>(tenantId: string, fn: (em: Em) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

/** Off: not_found (the feature does not exist for this academy). */
export async function requireTrialDayOn(a: Caller): Promise<void> {
  const on = (await config.capabilityFlag({ key: "video.trialDay" }, { authData: a })).on;
  if (!on) throw APIError.notFound(NOT_FOUND);
}

/** people's trial facts as the caller (registrations.review at the team), else not_found. */
export async function trialContext(
  a: Caller,
  req: { slotId?: string; candidateId?: string; registrationId?: string },
): Promise<Ctx> {
  try {
    return await people.trialVideoContext(req, { authData: a });
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "not_found" || code === "invalid_argument" || code === "permission_denied")
      throw APIError.notFound(NOT_FOUND);
    throw e;
  }
}

// --- settings ------------------------------------------------------------------------------------

export async function retentionDaysOf(tenantId: string): Promise<number> {
  const row = await inTenant(tenantId, (em) =>
    em.findOne(TrialVideoSettingsRow, { tenantId: tenantId as never }),
  );
  return trialVideoRetentionDays(row?.retentionDays);
}

/** Trial video retention is an academy setting: edited on the academy root (ACA-2649). */
const editsSettings = (a: Caller) => can(a, "settings.tenant.edit", academyRootOf(a));

export async function trialSettings(a: Caller): Promise<TrialVideoSettingsWire> {
  if (!editsSettings(a) && !can(a, "registrations.review", null))
    throw APIError.notFound(NOT_FOUND);
  return {
    retentionDays: await retentionDaysOf(a.tenantID),
    defaultDays: TRIAL_VIDEO_RETENTION_DEFAULT_DAYS,
    minDays: TRIAL_VIDEO_RETENTION_MIN_DAYS,
    maxDays: TRIAL_VIDEO_RETENTION_MAX_DAYS,
    canEdit: editsSettings(a),
  };
}

export async function saveTrialSettings(
  a: Caller,
  retentionDays: number,
): Promise<TrialVideoSettingsWire> {
  if (!editsSettings(a))
    throw APIError.permissionDenied("your role can't change the trial video retention");
  if (
    !Number.isInteger(retentionDays) ||
    retentionDays < TRIAL_VIDEO_RETENTION_MIN_DAYS ||
    retentionDays > TRIAL_VIDEO_RETENTION_MAX_DAYS
  )
    throw APIError.invalidArgument(
      `Keep clips ${TRIAL_VIDEO_RETENTION_MIN_DAYS} to ${TRIAL_VIDEO_RETENTION_MAX_DAYS} days`,
    ).withDetails({
      fields: [
        {
          field: "retentionDays",
          message: `${TRIAL_VIDEO_RETENTION_MIN_DAYS}–${TRIAL_VIDEO_RETENTION_MAX_DAYS}`,
        },
      ],
    });
  const before = await retentionDaysOf(a.tenantID);
  await inTenant(a.tenantID, async (em) => {
    const row = await em.findOne(TrialVideoSettingsRow, { tenantId: a.tenantID as never });
    if (row) {
      row.retentionDays = retentionDays;
      row.updatedBy = a.userID as never;
      row.updatedAt = new Date();
    } else
      em.create(TrialVideoSettingsRow, {
        tenantId: a.tenantID as never,
        retentionDays,
        updatedBy: a.userID as never,
        updatedAt: new Date(),
      });
    await em.flush();
  });
  await recordAudit(a, a.tenantID, {
    action: "video_trial.settings_saved",
    scopePath: a.grantedPaths[0] ?? "",
    target: { type: "video_trial", id: a.tenantID, label: "trial video retention" },
    changes: [{ field: "retentionDays", before, after: retentionDays, class: "internal" }],
  });
  return trialSettings(a);
}

// --- views ---------------------------------------------------------------------------------------

/**
 * The detector a trial session asks for: the real one on the Doha CPU job (G-9: the job reads the
 * session's own stored video, kind-jobs.ts), the worker's scripted output otherwise, so a session
 * the fake analysed is a sample result.
 */
const trialDetector = (runner: string | null | undefined): VideoJobSpec["detector"] =>
  isCloudRunRunner(runner) ? "rf-detr" : "fake";

/** The session's tracks and stats were made by the demo engine (`sample-result.ts`). */
const sessionSample = (s: TrialVideoSession | null) =>
  !!s && isSampleResult(s.runner, trialDetector(s.runner));

/** A trial session's analysis spec (a 60 x 40 m pitch at 5 frames a second); no person in it. */
const trialAnalysisSpec = (
  sessionId: string,
  objectKey: string,
  durationS: number | null,
  runner: string,
): VideoJobSpec => ({
  jobId: sessionId,
  objectKey,
  durationS,
  analysisFps: 5,
  pitch: { lengthM: 60, widthM: 40 },
  detector: trialDetector(runner),
});

/**
 * Where a session's tracks and stats were processed (`processedIn`): the succeeded analysis job of
 * the session; null for the demo engine or before its analysis succeeded.
 */
const sessionPlace = (em: Em, s: TrialVideoSession): Promise<ProcessedIn | null> =>
  placeOf(em, "trial_analysis", s, { by: "owner" });

const sessionWire = (
  s: TrialVideoSession,
  processedIn: ProcessedIn | null,
): TrialVideoSessionWire => ({
  id: s.id,
  slotId: s.slotId,
  status: s.status,
  videoState: s.videoState,
  durationS: s.durationS ?? null,
  uploadedAt: iso(s.uploadedAt),
  retentionUntil: iso(s.retentionUntil),
  runner: s.runner ?? null,
  gpuSeconds: s.gpuSeconds,
  credits: s.credits,
  errorCode: s.errorCode ?? null,
  createdAt: s.createdAt.toISOString(),
  sample: sessionSample(s),
  processedIn,
});

/** A session as staff see it, with where it was processed (`sessionPlace`). */
const sessionView = async (
  tenantId: string,
  s: TrialVideoSession,
): Promise<TrialVideoSessionWire> =>
  sessionWire(s, await inTenant(tenantId, (em) => sessionPlace(em, s)));

interface SessionRows {
  tracks: TrialVideoTrack[];
  metrics: TrialVideoMetric[];
  assessments: TrialAssessment[];
  clips: TrialClip[];
}

/**
 * Where a session's results were processed: its analysis (tracks and stats) and each assessment's
 * succeeded clip job (a trial day's cut names its assessments in its spec, so the jobs since the
 * session was created are read).
 */
interface SessionPlaces {
  session: ProcessedIn | null;
  assessments: Map<string, ProcessedIn | null>;
}

async function sessionPlaces(
  em: Em,
  s: TrialVideoSession,
  assessments: readonly TrialAssessment[],
): Promise<SessionPlaces> {
  return {
    session: await sessionPlace(em, s),
    assessments: await placesOf(em, "trial_clips", assessments, {
      by: "since",
      since: s.createdAt,
    }),
  };
}

async function sessionRows(em: Em, sessionId: string): Promise<SessionRows> {
  const tracks = await em.find(
    TrialVideoTrackRow,
    { sessionId: sessionId as never },
    { orderBy: { trackId: "asc" } },
  );
  const metrics = await em.find(TrialVideoMetricRow, { sessionId: sessionId as never });
  const assessments = await em.find(TrialAssessmentRow, { sessionId: sessionId as never });
  const clips = assessments.length
    ? await em.find(
        TrialClipRow,
        { assessmentId: { $in: assessments.map((x) => x.id) as never[] } },
        { orderBy: { ord: "asc" } },
      )
    : [];
  return { tracks, metrics, assessments, clips };
}

/** A session's rows and where their results were processed, in one transaction. */
async function placedRows(
  em: Em,
  s: TrialVideoSession,
): Promise<{ rows: SessionRows; places: SessionPlaces }> {
  const rows = await sessionRows(em, s.id);
  return { rows, places: await sessionPlaces(em, s, rows.assessments) };
}

/** One trialist's view: nothing beyond the name and outcome without a valid consent. */
function trialistWire(
  c: Candidate,
  rows: SessionRows | null,
  s: TrialVideoSession | null,
  places: SessionPlaces | null,
): TrialistVideoWire {
  const base: TrialistVideoWire = {
    candidateId: c.id,
    firstName: c.firstName,
    lastName: c.lastName,
    outcome: c.outcome,
    // The actual state for staff (ACA-2158): an ask-again or a refusal is not "missing".
    consent: c.consentValid ? "valid" : c.consentState === "valid" ? "ask_again" : c.consentState,
    trackId: null,
    bibNumber: null,
    assessment: null,
    stats: [],
    clips: [],
    sample: false,
    processedIn: null,
  };
  if (!c.consentValid || !rows) return base;
  const track = rows.tracks.find((t) => t.candidateId === c.id);
  if (!track) return base;
  const assessment = rows.assessments.find((x) => x.candidateId === c.id) ?? null;
  // Clips cut from a sample session are samples whatever cut them.
  const assessmentSample = !!assessment && (sessionSample(s) || isSampleResult(assessment.runner));
  // Where they were processed: the session's analysis (the stats) and, for clips, the cut too.
  const sessionAt = places?.session ?? null;
  const assessmentAt = assessment
    ? farthestProcessedIn([sessionAt, places?.assessments.get(assessment.id) ?? null])
    : null;
  return {
    ...base,
    sample: sessionSample(s) || assessmentSample,
    processedIn: farthestProcessedIn([sessionAt, assessmentAt]),
    trackId: track.trackId,
    bibNumber: track.bibNumber ?? null,
    stats: trialVideoStats(rows.metrics.filter((m) => m.trackId === track.trackId)),
    assessment: assessment
      ? {
          id: assessment.id,
          status: assessment.status,
          clipCount: assessment.clipCount,
          blurredTracks: assessment.blurredTracks,
          purgeAt: assessment.purgeAt.toISOString(),
          sample: assessmentSample,
          processedIn: assessmentAt,
        }
      : null,
    clips:
      assessment && assessment.status === "ready"
        ? rows.clips
            .filter((x) => x.assessmentId === assessment.id && x.fileId)
            .map((x) => ({
              id: x.id,
              ord: x.ord,
              kind: x.kind,
              eventTMs: x.eventTMs,
              startMs: x.startMs,
              endMs: x.endMs,
              blurredTracks: x.blurredTracks,
              untrackedBlurred: x.untrackedBlurred,
              wholeBlurs: x.wholeBlurs,
            }))
        : [],
  };
}

async function sessionOfSlot(tenantId: string, slotId: string) {
  return inTenant(tenantId, (em) => em.findOne(TrialVideoSessionRow, { slotId: slotId as never }));
}

/** The trial session's video page: the session, its tracks and every trialist's view. */
export async function slotView(a: Caller, slotId: string): Promise<TrialVideoSlotWire> {
  fromPublicId("trialSlot", slotId);
  const ctx = await trialContext(a, { slotId });
  const s = await sessionOfSlot(a.tenantID, ctx.slotId);
  const found = s ? await inTenant(a.tenantID, (em) => placedRows(em, s)) : null;
  const rows = found?.rows ?? null;
  const consented = new Set(ctx.candidates.filter((c) => c.consentValid).map((c) => c.id));
  const live = ctx.candidates.filter((c) => c.status !== "cancelled");
  return {
    slotId: ctx.slotId,
    teamName: ctx.teamName,
    sportKey: ctx.sportKey,
    startsAt: ctx.startsAt,
    session: s ? sessionWire(s, found?.places.session ?? null) : null,
    tracks: (rows?.tracks ?? [])
      .map((t) => ({
        trackId: t.trackId,
        role: t.role,
        bibNumber: t.bibNumber ?? null,
        numberConfidence: t.numberConfidence,
        // A link whose consent lapsed is not shown (fail closed; the purge removes it).
        candidateId:
          t.candidateId && consented.has(t.candidateId) ? (t.candidateId as string) : null,
      }))
      .sort((x, y) => Number(x.trackId.slice(1)) - Number(y.trackId.slice(1))),
    trialists: live.map((c) => trialistWire(c, rows, s, found?.places ?? null)),
    withoutConsent: live.filter((c) => !c.consentValid).length,
    retentionDays: await retentionDaysOf(a.tenantID),
  };
}

/** One trialist (by trial candidate or registration id): next to the coach's outcome. */
export async function trialistView(
  a: Caller,
  req: { candidateId?: string; registrationId?: string },
): Promise<TrialistLookupWire> {
  if (req.candidateId) fromPublicId("trialCandidate", req.candidateId);
  else if (req.registrationId) fromPublicId("registration", req.registrationId);
  else throw APIError.invalidArgument("Name the trialist or the registration");
  const ctx = await trialContext(a, req);
  const c = ctx.candidates.find((x) => x.id === ctx.candidateId);
  if (!c) throw APIError.notFound(NOT_FOUND);
  const s = await sessionOfSlot(a.tenantID, ctx.slotId);
  const found = s ? await inTenant(a.tenantID, (em) => placedRows(em, s)) : null;
  return {
    slotId: ctx.slotId,
    sessionId: s?.id ?? null,
    trialist: trialistWire(c, found?.rows ?? null, s, found?.places ?? null),
  };
}

// --- the session: create, upload, analyse ----------------------------------------------------------

/** The session, when the caller reviews registrations at its trial's team (else not_found). */
export async function reviewedSession(a: Caller, sessionId: string) {
  if (!sessionId?.startsWith("vts_")) throw APIError.notFound(NOT_FOUND);
  fromPublicId("videoTrialSession", sessionId);
  const s = await inTenant(a.tenantID, (em) =>
    em.findOne(TrialVideoSessionRow, { id: sessionId as never }),
  );
  if (!s) throw APIError.notFound(NOT_FOUND);
  const ctx = await trialContext(a, { slotId: s.slotId });
  return { s, ctx };
}

/** Start the trial session's video (one per trial session; a second call returns it). */
export async function createSession(a: Caller, slotId: string): Promise<TrialVideoSessionWire> {
  fromPublicId("trialSlot", slotId);
  const ctx = await trialContext(a, { slotId });
  const s = await inTenant(a.tenantID, async (em) => {
    const prior = await em.findOne(TrialVideoSessionRow, { slotId: ctx.slotId as never });
    if (prior) return { row: prior, created: false };
    await em.execute(
      "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
      [fromPublicId("tenant", a.tenantID)],
    );
    const row = em.create(TrialVideoSessionRow, {
      id: newPublicId("videoTrialSession"),
      tenantId: a.tenantID as never,
      slotId: ctx.slotId as never,
      teamId: ctx.teamId as never,
      sportKey: ctx.sportKey,
      startsAt: new Date(ctx.startsAt),
      status: "awaiting_upload",
      videoState: "none",
      fileId: null,
      objectKey: null,
      durationS: null,
      runner: null,
      gpuSeconds: 0,
      credits: 0,
      errorCode: null,
      moments: [],
      uploadedAt: null,
      retentionUntil: null,
      createdBy: a.userID as never,
      createdAt: new Date(),
    });
    await em.flush();
    return { row, created: true };
  });
  if (s.created)
    await recordAudit(a, a.tenantID, {
      action: "video_trial.created",
      scopePath: a.grantedPaths[0] ?? "",
      target: { type: "video_trial", id: s.row.id, label: `${ctx.teamName} trial video` },
      changes: [{ field: "slotId", after: ctx.slotId, class: "internal" }],
    });
  return sessionView(a.tenantID, s.row);
}

/** Authorise a trial video upload (reviewer of the trial's team; no video yet). Run BEFORE the helper. */
export async function checkTrialUpload(a: Caller, sessionId: string) {
  const { s } = await reviewedSession(a, sessionId);
  if (s.videoState !== "none")
    throw APIError.failedPrecondition("This trial session already has its video");
  return s;
}

/**
 * Open the private `match_video` slot, owned by the session. Answers the file id only: the part
 * links are signed after the idempotency helper (`signedUploadStart`).
 */
export async function requestTrialUpload(
  a: Caller,
  sessionId: string,
  file: { name: string; mime: string; sizeBytes: number },
): Promise<{ fileId: string }> {
  const s = await checkTrialUpload(a, sessionId);
  const up = await files.requestVideoUpload({ ownerId: s.id, ...file }, { authData: a });
  await inTenant(a.tenantID, async (em) => {
    const row = await em.findOneOrFail(TrialVideoSessionRow, { id: s.id as never });
    row.fileId = up.file.id as never;
    await em.flush();
  });
  return { fileId: up.file.id };
}

/**
 * Every part is up: the raw video is stored (30 days) and analysed through the runner seam (the
 * trial day's own flag, `video.trialDay.runner`: the local fake only until Cloud Run is wired and
 * the video privacy assessment is signed). The runner is chosen first, so anything but the fake
 * is refused before anything changes.
 */
export async function trialUploaded(a: Caller, sessionId: string): Promise<TrialVideoSessionWire> {
  const { s, ctx } = await reviewedSession(a, sessionId);
  const choice = await runnerChoice(a, "trialDay");
  const runner = runnerFor(choice.value, { ...choiceGates(choice), kind: "trialDay" });
  if (s.videoState === "stored" && s.status !== "awaiting_upload")
    return sessionView(a.tenantID, s);
  if (!s.fileId) throw APIError.failedPrecondition("Upload the video first");
  // V3: analysed only for consented trialists. The consent is read server-side now (people's
  // trial facts as the caller); with no live trialist consented nothing changes and nothing is
  // analysed (the coach comes back once one has). The snapshot is kept on the job.
  const consent = trialConsentSnapshot(ctx.candidates);
  const refused = trialAnalysisRefusal(consent);
  if (refused) throw APIError.failedPrecondition(refused);
  const done = await files.completeVideoUpload(
    { ownerId: s.id, fileId: s.fileId },
    { authData: a },
  );
  const now = new Date();
  await inTenant(a.tenantID, async (em) => {
    const row = await em.findOneOrFail(TrialVideoSessionRow, { id: s.id as never });
    row.objectKey = done.objectKey;
    row.videoState = "stored";
    row.uploadedAt = now;
    row.retentionUntil = new Date(now.getTime() + RAW_RETENTION_MS);
    row.status = "analysing";
    row.runner = runner.name;
    await em.flush();
  });
  await recordAudit(a, a.tenantID, {
    action: "video_trial.uploaded",
    scopePath: a.grantedPaths[0] ?? "",
    target: { type: "video_trial", id: s.id, label: "trial video" },
    changes: [
      { field: "sizeBytes", after: done.file.sizeBytes, class: "internal" },
      { field: "runner", after: runner.name, class: "internal" },
    ],
  });
  const spec = trialAnalysisSpec(s.id, done.objectKey, s.durationS ?? null, runner.name);
  if (runner instanceof CloudRunJobRunner) {
    // The Doha CPU job analyses the session's stored video (kind `trial_analysis`); the session
    // stays `analysing` until its result is loaded (kind-loaders.ts) or the job fails.
    try {
      await submitCloudRunKindJob(
        a,
        {
          kind: "trial_analysis",
          ownerId: s.id,
          matchId: null,
          footageS: s.durationS ?? null,
          workerSpec: workerSpecOf(spec),
          consent,
        },
        runner.runtime,
        runner,
      );
    } catch (e) {
      await failSession(a.tenantID, s.id, "runner_failed");
      throw e;
    }
    return sessionView(
      a.tenantID,
      await inTenant(a.tenantID, (em) =>
        em.findOneOrFail(TrialVideoSessionRow, { id: s.id as never }),
      ),
    );
  }
  let outcome: Awaited<ReturnType<typeof runner.run>>;
  try {
    outcome = await runner.run(spec, {
      done: (result) => ingestTrialResult(a, s.id, result),
      failed: (code) => failSession(a.tenantID, s.id, code),
    });
  } catch (e) {
    await failSession(a.tenantID, s.id, "runner_failed");
    throw e;
  }
  if (outcome.kind === "done") await ingestTrialResult(a, s.id, outcome.result);
  return sessionView(
    a.tenantID,
    await inTenant(a.tenantID, (em) =>
      em.findOneOrFail(TrialVideoSessionRow, { id: s.id as never }),
    ),
  );
}

async function failSession(tenantId: string, sessionId: string, code: string) {
  await inTenant(tenantId, async (em) => {
    const row = await em.findOne(TrialVideoSessionRow, { id: sessionId as never });
    if (!row) return;
    row.status = "failed";
    row.errorCode = code;
    await em.flush();
  });
}

/**
 * Load the session's analysis: the shared schema (anything outside it, a face or an athlete id,
 * makes it invalid), GPU seconds metered once (ref = the session id), then tracks (bib numbers,
 * nobody linked), per-track metrics and the moments clips are cut around.
 */
export async function ingestTrialResult(a: Caller, sessionId: string, raw: unknown) {
  const parsed = parseVideoResult(raw);
  if (!parsed.ok) {
    warn("trial video: invalid result", { session: sessionId, error: parsed.error });
    await failSession(a.tenantID, sessionId, "invalid_result");
    throw APIError.invalidArgument(`invalid result: ${parsed.error}`);
  }
  const r = parsed.result;
  const s = await inTenant(a.tenantID, (em) =>
    em.findOneOrFail(TrialVideoSessionRow, { id: sessionId as never }),
  );
  let credits = 0;
  // The Doha CPU job is metered on its own job row (footage minutes, CPU seconds), not in credits.
  if (!isCloudRunRunner(s.runner))
    try {
      credits = (
        await ai.meterExternal(
          {
            capability: "video.trialDay",
            provider: s.runner === "batch" ? "gpu-batch" : "gpu-fake",
            refId: sessionId,
            gpuSeconds: r.gpuSeconds,
          },
          { authData: a },
        )
      ).credits;
    } catch (e) {
      await failSession(a.tenantID, sessionId, "not_metered");
      throw e;
    }
  await inTenant(a.tenantID, async (em) => {
    const row = await em.findOneOrFail(TrialVideoSessionRow, { id: sessionId as never });
    await em.nativeDelete(TrialVideoTrackRow, { sessionId: sessionId as never });
    await em.nativeDelete(TrialVideoMetricRow, { sessionId: sessionId as never });
    // A referee is never a trialist: no bib number and no numbers are kept for one (finding #27).
    const referees = new Set(r.tracks.filter((t) => t.role === "referee").map((t) => t.trackId));
    for (const t of r.tracks)
      em.create(TrialVideoTrackRow, {
        id: newPublicId("videoTrialTrack"),
        tenantId: a.tenantID as never,
        sessionId: sessionId as never,
        trackId: t.trackId,
        role: t.role,
        bibNumber: referees.has(t.trackId) ? null : t.shirtNumber,
        numberConfidence: referees.has(t.trackId) ? 0 : t.shirtNumberConfidence,
        candidateId: null,
        linkedBy: null,
        linkedAt: null,
      });
    for (const m of r.metrics.filter((x) => !referees.has(x.trackId)))
      em.create(TrialVideoMetricRow, {
        id: newPublicId("videoTrialMetric"),
        tenantId: a.tenantID as never,
        sessionId: sessionId as never,
        trackId: m.trackId,
        metric: m.metric,
        value: m.value,
        confidence: m.confidence,
      });
    row.moments = r.events.map((e): TrialMoment => ({
      kind: e.kind,
      tMs: e.tMs,
      trackId: e.trackId,
      confidence: e.confidence,
    }));
    row.durationS = r.durationS;
    row.gpuSeconds = r.gpuSeconds;
    row.credits = credits;
    row.status = "review";
    row.errorCode = null;
    await em.flush();
  });
}

/**
 * The review window is over (the raw video is gone, so no trialist can be linked and cut any
 * more): every track not linked to a consented trialist keeps no bib number, no numbers and no
 * moment tied to it (finding #27, as `excludeUnlinked` for a match). A linked track keeps its own
 * until the trialist's purge. Returns how many tracks were excluded.
 */
export async function excludeUnlinkedTrialTracks(em: Em, sessionId: string): Promise<number> {
  const tracks = await em.find(TrialVideoTrackRow, { sessionId: sessionId as never });
  const excluded = tracks.filter((t) => !t.candidateId);
  if (!excluded.length) return 0;
  const ids = excluded.map((t) => t.trackId);
  await em.nativeDelete(TrialVideoMetricRow, {
    sessionId: sessionId as never,
    trackId: { $in: ids },
  });
  for (const t of excluded) {
    t.bibNumber = null;
    t.numberConfidence = 0;
  }
  const s = await em.findOne(TrialVideoSessionRow, { id: sessionId as never });
  if (s?.moments?.length)
    s.moments = s.moments.map((m) =>
      m.trackId !== null && ids.includes(m.trackId) ? { ...m, trackId: null } : m,
    );
  await em.flush();
  return excluded.length;
}

// --- linking a trialist to a track ---------------------------------------------------------------

/**
 * Staff say which track is a trialist (or clear it). Only a trialist of this trial with a valid
 * video consent, to one non-referee track at a time. Changing or clearing a link deletes the
 * trialist's clips (they were cut around the old track).
 */
export async function linkTrialTrack(
  a: Caller,
  sessionId: string,
  trackId: string,
  candidateId: string | null,
): Promise<TrialVideoSlotWire> {
  const { s, ctx } = await reviewedSession(a, sessionId);
  if (s.status !== "review")
    throw APIError.failedPrecondition("The trial video isn't ready for review yet");
  if (candidateId) {
    fromPublicId("trialCandidate", candidateId);
    const c = ctx.candidates.find((x) => x.id === candidateId);
    if (!c) throw APIError.invalidArgument("Only a trialist of this session can be linked");
    if (!c.consentValid)
      throw APIError.failedPrecondition(
        "No video consent on the trial registration: this trialist stays blurred",
      );
  }
  const dropped = await inTenant(a.tenantID, async (em) => {
    const t = await em.findOne(TrialVideoTrackRow, { sessionId: s.id as never, trackId });
    if (!t) throw APIError.notFound(NOT_FOUND);
    if (t.role === "referee")
      throw APIError.failedPrecondition("Only a player on the pitch can be a trialist");
    if (candidateId) {
      const other = await em.findOne(TrialVideoTrackRow, {
        sessionId: s.id as never,
        candidateId: candidateId as never,
        trackId: { $ne: trackId },
      });
      if (other)
        throw APIError.failedPrecondition("This trialist is already linked to another track");
    }
    const previous = (t.candidateId as string | null) ?? null;
    t.candidateId = candidateId as never;
    t.linkedBy = (candidateId ? a.userID : null) as never;
    t.linkedAt = candidateId ? new Date() : null;
    await em.flush();
    return previous && previous !== candidateId ? previous : null;
  });
  if (dropped) await removeAssessments(a.tenantID, { sessionId: s.id, candidateId: dropped }, a);
  await recordAudit(a, a.tenantID, {
    action: "video_trial.track_linked",
    scopePath: a.grantedPaths[0] ?? "",
    target: { type: "video_trial", id: s.id, label: trackId },
    changes: [
      { field: "trackId", after: trackId, class: "internal" },
      { field: "linked", after: candidateId !== null, class: "internal" },
    ],
  });
  return slotView(a, s.slotId);
}

// --- cutting a trialist's clips ------------------------------------------------------------------

async function purgeAtFor(tenantId: string, c: Candidate, sessionAt: Date): Promise<Date> {
  return trialVideoPurgeAt({
    outcome: c.outcome as TrialVideoOutcome,
    closedAt: c.closedAt ? new Date(c.closedAt) : null,
    sessionAt,
    retentionDays: await retentionDaysOf(tenantId),
  });
}

/**
 * Cut the clips of every linked, consented trialist without live clips: windows around their
 * confident moments, the clip step keeping only their track (everyone else blurred), the result
 * checked, GPU seconds metered, the files stored, and the consent re-checked afterwards.
 */
export async function assessTrialists(a: Caller, sessionId: string): Promise<TrialAssessCutWire> {
  const { s, ctx } = await reviewedSession(a, sessionId);
  if (s.status !== "review")
    throw APIError.failedPrecondition("The trial video isn't ready for review yet");
  if (s.videoState !== "stored" || !s.objectKey)
    throw APIError.failedPrecondition(
      "The raw video is no longer kept (30 days after upload), so no clips can be cut",
    );
  const choice = await runnerChoice(a, "trialDay");
  const runner = clipRunnerFor(choice.value, { ...choiceGates(choice), kind: "trialDay" });
  // On the CPU job the worker finds every person's box by re-running the session's analysis, which
  // it can do only for a session analysed on the CPU job: anything else is refused here, before
  // any row exists.
  // The same holds on the GPU job: the session must have been analysed on the GPU job.
  const cpuAnalysis = isCloudRunRunner(runner.name)
    ? await cpuTrialAnalysisSpec(a.tenantID, s.id, runner.name)
    : null;
  if (isCloudRunRunner(runner.name) && !cpuAnalysis)
    throw APIError.failedPrecondition(
      runner.name === CLOUDRUN
        ? "Trialist clips on the CPU job need the trial video analysed on the CPU job first"
        : "Trialist clips on the GPU job need the trial video analysed on the GPU job first",
    );
  const rows = await inTenant(a.tenantID, (em) => sessionRows(em, s.id));
  const live = new Set(
    rows.assessments
      .filter((x) => (LIVE as readonly string[]).includes(x.status))
      .map((x) => x.candidateId as string),
  );
  const byId = new Map(ctx.candidates.map((c) => [c.id, c]));
  let withoutMoments = 0;
  const plans: {
    c: Candidate;
    trackId: string;
    clips: ReturnType<typeof planHighlightClips>;
    purgeAt: Date;
  }[] = [];
  for (const t of rows.tracks) {
    const c = t.candidateId ? byId.get(t.candidateId) : undefined;
    if (!c || !c.consentValid || live.has(c.id) || t.role === "referee") continue;
    const clips = planHighlightClips(s.moments, t.trackId, s.durationS ?? 0);
    if (!clips.length) {
      withoutMoments++;
      continue;
    }
    plans.push({
      c,
      trackId: t.trackId,
      clips,
      purgeAt: await purgeAtFor(a.tenantID, c, s.startsAt),
    });
  }
  if (!plans.length) return { sessionId: s.id, created: 0, cutting: 0, withoutMoments, failed: 0 };

  const created = await inTenant(a.tenantID, async (em) => {
    // Earlier failed attempts of these trialists go (one assessment per trialist and session).
    await em.nativeDelete(TrialAssessmentRow, {
      sessionId: s.id as never,
      candidateId: { $in: plans.map((p) => p.c.id) as never[] },
      status: "failed",
    });
    const out: { assessmentId: string; plan: (typeof plans)[number]; clipIds: string[] }[] = [];
    for (const p of plans) {
      const row = em.create(TrialAssessmentRow, {
        id: newPublicId("videoTrialAssessment"),
        tenantId: a.tenantID as never,
        sessionId: s.id as never,
        candidateId: p.c.id as never,
        trackId: p.trackId,
        status: "cutting",
        runner: runner.name,
        clipCount: p.clips.length,
        blurredTracks: 0,
        errorCode: null,
        purgeAt: p.purgeAt,
        createdBy: a.userID as never,
        createdAt: new Date(),
      });
      // No ORM relation between the rows: the assessment first, its clips after.
      await em.flush();
      const clipIds = p.clips.map((x, i) => {
        const clip = em.create(TrialClipRow, {
          id: newPublicId("videoTrialClip"),
          tenantId: a.tenantID as never,
          assessmentId: row.id,
          ord: i + 1,
          kind: x.kind,
          eventTMs: x.eventTMs,
          startMs: x.startMs,
          endMs: x.endMs,
          fileId: null,
          blurredTracks: 0,
          untrackedBlurred: 0,
          wholeBlurs: 0,
        });
        return clip.id as string;
      });
      out.push({ assessmentId: row.id, plan: p, clipIds });
    }
    await em.flush();
    return out;
  });
  const ids = created.map((c) => c.assessmentId);

  const spec = HighlightJobSpecV1.parse({
    schemaVersion: 1,
    jobId: ids[0]!,
    objectKey: s.objectKey,
    blur: { mode: "box", padRatio: 0.15, wholePictureWithoutBoxes: true },
    reels: created.map((c) => ({
      reelId: c.assessmentId,
      featuredTrackId: c.plan.trackId,
      keepTrackIds: trialKeepTracks(c.plan.trackId),
      clips: c.plan.clips.map((x, i) => ({
        clipId: c.clipIds[i]!,
        kind: x.kind,
        startMs: x.startMs,
        endMs: x.endMs,
      })),
    })),
  });
  let outcome: Awaited<ReturnType<typeof runner.run>>;
  try {
    outcome = await runner.run(spec, {
      trackIds: rows.tracks.map((t) => t.trackId),
      ...(cpuAnalysis
        ? {
            job: {
              a,
              kind: "trial_clips" as const,
              ownerId: ids[0]!,
              matchId: null,
              sessionId: s.id,
              footageS: s.durationS ?? null,
              analysis: cpuAnalysis,
              // A trial track keeps no position: the re-run must find the same track ids.
              expectTracks: rows.tracks.map((t) => ({ trackId: t.trackId })),
            },
          }
        : {}),
    });
  } catch (e) {
    await failAssessments(a.tenantID, ids, "runner_failed");
    throw e;
  }
  if ("submitted" in outcome) {
    // The Doha CPU job cuts them: the assessments stay `cutting` until its result is loaded
    // (`loadCloudRunTrialClips`), or fail with the job.
    await recordAudit(a, a.tenantID, {
      action: "video_trial.assessed",
      scopePath: a.grantedPaths[0] ?? "",
      target: { type: "video_trial", id: s.id, label: "trialist clips" },
      changes: [
        { field: "assessments", after: 0, class: "internal" },
        { field: "cutting", after: ids.length, class: "internal" },
        { field: "runner", after: runner.name, class: "internal" },
      ],
    });
    return { sessionId: s.id, created: 0, cutting: ids.length, withoutMoments, failed: 0 };
  }
  const bytesOf = outcome.files;
  const out = await finishTrialCut(a, s.id, spec, outcome.result, runner.name, (x) => {
    const bytes = bytesOf.get(x.clipId);
    if (!bytes?.length) throw APIError.internal("clip step left no file");
    return files
      .storeGenerated(
        {
          purpose: PURPOSE,
          ownerId: x.assessmentId,
          name: x.fileName,
          mime: "video/mp4",
          base64: bytes.toString("base64"),
        },
        { authData: a },
      )
      .then((f) => f.file.id);
  });
  if (out.refused)
    return { sessionId: s.id, created: 0, cutting: 0, withoutMoments, failed: ids.length };

  // Consent may have changed while the clip step ran: a trialist refused or withdrawn since (or
  // gone) loses everything. A consent only asked again (an older text, ACA-2125) keeps the clips,
  // hidden until it is answered again: a text change never deletes.
  const fresh = await trialContext(a, { slotId: s.slotId });
  for (const c of created) {
    const cur = fresh.candidates.find((x) => x.id === c.plan.c.id);
    if (!cur || trialVideoConsentPurges(cur.consentState))
      await purgeTrialist(a.tenantID, c.plan.c.id, "consent");
  }

  await recordAudit(a, a.tenantID, {
    action: "video_trial.assessed",
    scopePath: a.grantedPaths[0] ?? "",
    target: { type: "video_trial", id: s.id, label: "trialist clips" },
    changes: [
      { field: "assessments", after: out.stored, class: "internal" },
      { field: "failed", after: out.failed, class: "internal" },
      { field: "runner", after: runner.name, class: "internal" },
    ],
  });
  return { sessionId: s.id, created: out.stored, cutting: 0, withoutMoments, failed: out.failed };
}

/** One trialist clip to store in its slot (bytes from the fake, or a CPU job's output). */
interface TrialClipToStore {
  assessmentId: string;
  clipId: string;
  fileName: string;
}

/**
 * The analysis spec a trial clip cut on the CPU job re-runs to find every person's box: the spec
 * of the session's own analysis on the CPU job (null when it was analysed by anything else).
 */
async function cpuTrialAnalysisSpec(tenantId: string, sessionId: string, runnerName: string) {
  const run = await inTenant(tenantId, (em) =>
    em.findOne(
      VideoJobRow,
      { kind: "trial_analysis", ownerId: sessionId, status: "succeeded" },
      { orderBy: { createdAt: "desc" } },
    ),
  );
  return run?.runner === runnerName && run.workerSpec ? run.workerSpec : null;
}

/**
 * Store a trial cut's result: refused whole when it left anyone else visible; GPU seconds metered
 * as credits for the fake and the GPU runner (a CPU job is metered on its job row); each
 * assessment still `cutting` gets its clips and is ready.
 */
async function finishTrialCut(
  a: Caller,
  sessionId: string,
  spec: HighlightJobSpecV1,
  raw: unknown,
  runnerName: string,
  store: (x: TrialClipToStore) => Promise<string>,
): Promise<{ stored: number; failed: number; refused: boolean }> {
  const ids = spec.reels.map((r) => r.reelId);
  const checked = checkHighlightResult(spec, raw);
  if (!checked.ok) {
    // Fail closed: nothing of a result that left someone else visible is kept.
    warn("trial video: clip step result refused", { job: spec.jobId, error: checked.error });
    await failAssessments(a.tenantID, ids, "invalid_result");
    await recordAudit(a, a.tenantID, {
      action: "video_trial.refused",
      scopePath: a.grantedPaths[0] ?? "",
      target: { type: "video_trial", id: sessionId, label: "trialist clips" },
      changes: [{ field: "assessments", after: ids.length, class: "internal" }],
    });
    return { stored: 0, failed: ids.length, refused: true };
  }
  if (!isCloudRunRunner(runnerName))
    try {
      await ai.meterExternal(
        {
          capability: "video.trialDay",
          provider: runnerName === "fake" ? "gpu-fake" : "gpu-batch",
          refId: spec.jobId,
          gpuSeconds: checked.result.gpuSeconds,
        },
        { authData: a },
      );
    } catch (e) {
      await failAssessments(a.tenantID, ids, "not_metered");
      throw e;
    }

  // A re-load (the poll after a lost answer) skips assessments already stored.
  const open = new Set(
    (
      await inTenant(a.tenantID, (em) =>
        em.find(TrialAssessmentRow, { id: { $in: ids as never[] }, status: "cutting" }),
      )
    ).map((x) => x.id as string),
  );
  let stored = 0;
  let failed = 0;
  for (const res of checked.result.reels) {
    if (!open.has(res.reelId)) continue;
    try {
      const fileIds = new Map<string, string>();
      for (const [i, clip] of res.clips.entries())
        fileIds.set(
          clip.clipId,
          await store({
            assessmentId: res.reelId,
            clipId: clip.clipId,
            fileName: `trial-clip-${i + 1}.mp4`,
          }),
        );
      await inTenant(a.tenantID, async (em) => {
        const row = await em.findOneOrFail(TrialAssessmentRow, { id: res.reelId as never });
        let blurred = 0;
        for (const clip of res.clips) {
          const x = await em.findOneOrFail(TrialClipRow, { id: clip.clipId as never });
          x.fileId = fileIds.get(clip.clipId)! as never;
          x.blurredTracks = clip.blurredTrackIds.length;
          x.untrackedBlurred = clip.untrackedBlurred;
          x.wholeBlurs = clip.wholePictureBlurs;
          blurred += clip.blurredTrackIds.length + clip.untrackedBlurred;
        }
        row.blurredTracks = blurred;
        row.status = "ready";
        await em.flush();
      });
      stored++;
    } catch (e) {
      warn("trial video: storing clips failed", {
        assessment: res.reelId,
        error: e instanceof APIError ? e.code : "error",
      });
      await files
        .removeOwnedFiles({ ownerId: res.reelId, purpose: PURPOSE }, { authData: a })
        .catch(() => undefined);
      await failAssessments(a.tenantID, [res.reelId], "store_failed");
      failed++;
    }
  }
  return { stored, failed, refused: false };
}

/**
 * A trial session the Doha CPU job analysed (kind-loaders.ts), as the person who started it.
 * Returns a refusal code (the job and the session then fail) or null once loaded (or already).
 */
export async function loadCloudRunTrialAnalysis(
  a: Caller,
  job: { ownerId?: string | null },
  result: Record<string, unknown>,
): Promise<string | null> {
  const sessionId = job.ownerId ?? "";
  const s = await inTenant(a.tenantID, (em) =>
    em.findOne(TrialVideoSessionRow, { id: sessionId as never }),
  );
  if (!s) return "input_unavailable";
  if (s.status !== "analysing") return null;
  try {
    await ingestTrialResult(a, sessionId, result);
  } catch (e) {
    if (e instanceof APIError && e.code === ErrCode.InvalidArgument) return "invalid_result";
    throw e;
  }
  return null;
}

/**
 * A trialist clip cut the Doha CPU job finished, as the person who started it: the clips are
 * copied from the job's outputs into their slots, then each trialist's consent is re-read as the
 * system (a trialist refused, withdrawn or gone since loses everything). Returns a refusal code
 * or null once stored.
 */
export async function loadCloudRunTrialClips(
  a: Caller,
  job: {
    id: string;
    runner?: string | null;
    workerSpec?: Record<string, unknown> | null;
    /** The attempt that wrote the clips (the Doha outputs are kept per attempt). */
    attempts?: number;
  },
  result: Record<string, unknown>,
): Promise<string | null> {
  const parsed = HighlightJobSpecV1.safeParse(job.workerSpec?.cut);
  const sessionId = typeof job.workerSpec?.sessionId === "string" ? job.workerSpec.sessionId : "";
  if (!parsed.success || !sessionId) return "invalid_result";
  const runnerName = cloudRunRunnerOfRow(job.runner);
  const out = await finishTrialCut(a, sessionId, parsed.data, result, runnerName, (x) =>
    files
      .storeVideoJobOutput(
        {
          jobId: job.id,
          name: `${x.clipId}.mp4`,
          purpose: PURPOSE,
          ownerId: x.assessmentId,
          fileName: x.fileName,
          ...(job.attempts ? { attempt: job.attempts } : {}),
        },
        { authData: a },
      )
      .then((f) => f.file.id),
  );
  if (out.refused) return "invalid_result";
  const ids = parsed.data.reels.map((r) => r.reelId);
  const candidates = (
    await inTenant(a.tenantID, (em) => em.find(TrialAssessmentRow, { id: { $in: ids as never[] } }))
  ).map((x) => x.candidateId as string);
  if (candidates.length) {
    const system = authAs({ tenantID: a.tenantID, name: SYSTEM });
    const now = await people.trialVideoOutcomes({ candidateIds: candidates }, { authData: system });
    for (const id of now.missing) await purgeTrialist(a.tenantID, id, "consent");
    for (const o of now.outcomes)
      if (trialVideoConsentPurges(o.consentState))
        await purgeTrialist(a.tenantID, o.candidateId, "consent");
  }
  await recordAudit(a, a.tenantID, {
    action: "video_trial.assessed",
    scopePath: a.grantedPaths[0] ?? "",
    target: { type: "video_trial", id: sessionId, label: "trialist clips" },
    changes: [
      { field: "assessments", after: out.stored, class: "internal" },
      { field: "failed", after: out.failed, class: "internal" },
      { field: "runner", after: runnerName, class: "internal" },
    ],
  });
  return null;
}

/** The CPU job failed: a trial analysis fails its session; a clip cut, its assessments still cutting. */
export async function failCloudRunTrial(
  tenantId: string,
  job: { kind: string; ownerId?: string | null; workerSpec?: Record<string, unknown> | null },
  code: string,
): Promise<void> {
  if (job.kind === "trial_analysis") {
    await inTenant(tenantId, (em) =>
      em.nativeUpdate(
        TrialVideoSessionRow,
        { id: (job.ownerId ?? "") as never, status: "analysing" },
        { status: "failed", errorCode: code },
      ),
    );
    return;
  }
  const parsed = HighlightJobSpecV1.safeParse(job.workerSpec?.cut);
  if (!parsed.success) return;
  await failAssessments(
    tenantId,
    parsed.data.reels.map((r) => r.reelId),
    code,
    { onlyCutting: true },
  );
}

async function failAssessments(
  tenantId: string,
  ids: readonly string[],
  code: string,
  opts: { onlyCutting?: boolean } = {},
) {
  if (!ids.length) return;
  await inTenant(tenantId, async (em) => {
    const rows = await em.find(TrialAssessmentRow, {
      id: { $in: ids as never[] },
      ...(opts.onlyCutting ? { status: "cutting" } : {}),
    });
    if (!rows.length) return;
    const failing = rows.map((r) => r.id);
    await em.nativeUpdate(
      TrialAssessmentRow,
      { id: { $in: failing as never[] } },
      { status: "failed", errorCode: code },
    );
    await em.nativeUpdate(
      TrialClipRow,
      { assessmentId: { $in: failing as never[] } },
      { fileId: null },
    );
  });
}

// --- playback ------------------------------------------------------------------------------------

/**
 * A five-minute signed link to one clip: registrations.review at the trial's team, and only while
 * the trialist's consent stands. Anyone else gets not_found.
 */
export async function playTrialClip(a: Caller, clipId: string): Promise<TrialClipPlayWire> {
  if (!clipId?.startsWith("vtc_")) throw APIError.notFound(NOT_FOUND);
  fromPublicId("videoTrialClip", clipId);
  const found = await inTenant(a.tenantID, async (em) => {
    const clip = await em.findOne(TrialClipRow, { id: clipId as never });
    const x = clip
      ? await em.findOne(TrialAssessmentRow, { id: clip.assessmentId as never })
      : null;
    const s = x ? await em.findOne(TrialVideoSessionRow, { id: x.sessionId as never }) : null;
    return clip && x && s ? { clip, x, s } : null;
  });
  if (!found || !found.clip.fileId || found.x.status !== "ready")
    throw APIError.notFound(NOT_FOUND);
  const ctx = await trialContext(a, { slotId: found.s.slotId });
  if (!ctx.candidates.find((c) => c.id === found.x.candidateId)?.consentValid)
    throw APIError.notFound(NOT_FOUND);
  return files.ownedFileUrl(
    { fileId: found.clip.fileId, ownerId: found.x.id, purpose: PURPOSE },
    { authData: a },
  );
}

// --- deletion, withdrawal, retention -------------------------------------------------------------

/** Remove assessments (their clip files first, then the rows). Safe to repeat. */
async function removeAssessments(
  tenantId: string,
  where: { sessionId?: string; candidateId?: string },
  authData: AuthData,
): Promise<number> {
  const rows = await inTenant(tenantId, (em) =>
    em.find(TrialAssessmentRow, {
      ...(where.sessionId ? { sessionId: where.sessionId as never } : {}),
      ...(where.candidateId ? { candidateId: where.candidateId as never } : {}),
    }),
  );
  for (const x of rows)
    await files.removeOwnedFiles({ ownerId: x.id, purpose: PURPOSE }, { authData });
  if (rows.length)
    await inTenant(tenantId, (em) =>
      em.nativeDelete(TrialAssessmentRow, { id: { $in: rows.map((x) => x.id) as never[] } }),
    );
  return rows.length;
}

/** What one trialist's purge removed (counts only). */
export interface TrialistPurge {
  assessments: number;
  tracks: number;
  /** Trial sessions whose derived copies or jobs went (a consent withdrawal only). */
  sessions: number;
  jobsCancelled: number;
  blursRemoved: number;
  outputsRemoved: number;
}

/**
 * Everything of one trialist in every trial session of the academy: clips (files first), the
 * assessments, the stats of their linked track, and the link itself. With `withdrawal` (people's
 * consent event, which names the trialist's slot) it first reaches every derived copy of each
 * session that can show them (consent-purge.ts): the face-blurred copies removed now, the open
 * trial analysis, clip and blur jobs cancelled, leftover outputs cleared. Not from a job's own
 * load (that job would be cancelled under itself): the event has already purged by then. Audited
 * with ids and counts only. Returns what went.
 */
export async function purgeTrialist(
  tenantId: string,
  candidateId: string,
  reason: "consent" | "retention",
  withdrawal: { slotId: string | null } | null = null,
): Promise<TrialistPurge> {
  const system = authAs({ tenantID: tenantId, name: SYSTEM });
  // Before the assessments and links go: they are among the ways a session is known to show them.
  const derived =
    reason === "consent" && withdrawal
      ? await purgeTrialSessionsShowing(tenantId, candidateId, withdrawal.slotId)
      : null;
  const sessions = derived?.sessionIds.length ?? 0;
  const jobsCancelled = derived?.jobsCancelled ?? 0;
  const blursRemoved = derived?.blursRemoved ?? 0;
  const outputsRemoved = derived?.outputsRemoved ?? 0;
  const assessments = await removeAssessments(tenantId, { candidateId }, system);
  const tracks = await inTenant(tenantId, async (em) => {
    const linked = await em.find(TrialVideoTrackRow, { candidateId: candidateId as never });
    for (const t of linked) {
      await em.nativeDelete(TrialVideoMetricRow, {
        sessionId: t.sessionId as never,
        trackId: t.trackId,
      });
      t.candidateId = null;
      t.linkedBy = null;
      t.linkedAt = null;
    }
    await em.flush();
    return linked.length;
  });
  const counts = `${assessments}:${tracks}:${sessions}:${jobsCancelled}:${blursRemoved}:${outputsRemoved}`;
  if (assessments || tracks || sessions)
    await recordSystemAudit(tenantId, "video-analysis", {
      action:
        reason === "consent" ? "video_trial.consent_withdrawn" : "video_trial.retention_deleted",
      scopePath: "",
      target: { type: "video_trial", id: candidateId, label: "trialist clips and stats" },
      changes: [
        { field: "assessments", after: assessments, class: "internal" },
        { field: "tracks", after: tracks, class: "internal" },
        ...(derived ? trialPurgeChanges(derived) : []),
      ],
      dedupeKey: `trial-video-${reason}:${tenantId}:${candidateId}:${counts}`,
    });
  return { assessments, tracks, sessions, jobsCancelled, blursRemoved, outputsRemoved };
}

/** Delete the session: clips, the raw video, and every row (cascade). */
export async function deleteSession(a: Caller, sessionId: string): Promise<{ ok: boolean }> {
  const { s } = await reviewedSession(a, sessionId);
  await removeAssessments(a.tenantID, { sessionId: s.id }, a);
  // A blurred copy never outlives its original (blur.ts).
  await purgeBlursOf(a.tenantID, s.id);
  await files.purgeMatchVideo({ tenantId: a.tenantID, ownerId: s.id });
  await inTenant(a.tenantID, (em) => em.nativeDelete(TrialVideoSessionRow, { id: s.id as never }));
  await recordAudit(a, a.tenantID, {
    action: "video_trial.deleted",
    scopePath: a.grantedPaths[0] ?? "",
    target: { type: "video_trial", id: s.id, label: "trial video" },
  });
  return { ok: true };
}

async function knownTenants(): Promise<string[]> {
  const orm = await getOrm();
  const rows = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/**
 * Daily, per academy: each linked trialist's outcome from people → purged when the consent was
 * refused or withdrawn, the trialist is gone, or the retention date passed (else the date is kept
 * current). A consent only asked again (an older consent text, ACA-2125) is NOT a purge reason:
 * the clips stay hidden and are kept until the retention date; raw trial video past 30 days purged; a session with no video and nobody linked left
 * (and older than 30 days) deleted.
 */
export async function runTrialRetention(
  now: Date = new Date(),
): Promise<{ purged: number; sessions: number }> {
  let purged = 0;
  let sessions = 0;
  for (const tenantId of await knownTenants())
    try {
      const system = authAs({ tenantID: tenantId, name: SYSTEM });
      const { all, linked } = await inTenant(tenantId, async (em) => ({
        all: await em.find(TrialVideoSessionRow, {}),
        linked: await em.find(TrialVideoTrackRow, { candidateId: { $ne: null } }),
      }));
      if (!all.length) continue;
      const ids = [...new Set(linked.map((t) => t.candidateId as string))];
      const out = ids.length
        ? await people.trialVideoOutcomes({ candidateIds: ids }, { authData: system })
        : { outcomes: [], missing: [] };
      const retention = await retentionDaysOf(tenantId);
      for (const id of out.missing) {
        await purgeTrialist(tenantId, id, "retention");
        purged++;
      }
      for (const o of out.outcomes) {
        // Only an explicit refusal or withdrawal deletes; "ask again" falls through to retention.
        if (trialVideoConsentPurges(o.consentState)) {
          await purgeTrialist(tenantId, o.candidateId, "consent");
          purged++;
          continue;
        }
        const due = trialVideoPurgeAt({
          outcome: o.outcome,
          closedAt: o.closedAt ? new Date(o.closedAt) : null,
          sessionAt: new Date(o.sessionAt),
          retentionDays: retention,
        });
        if (due.getTime() <= now.getTime()) {
          await purgeTrialist(tenantId, o.candidateId, "retention");
          purged++;
        } else
          await inTenant(tenantId, (em) =>
            em.nativeUpdate(
              TrialAssessmentRow,
              { candidateId: o.candidateId as never, purgeAt: { $ne: due } },
              { purgeAt: due },
            ),
          );
      }
      for (const s of all) {
        if (s.videoState === "stored" && s.retentionUntil && s.retentionUntil <= now) {
          await purgeBlursOf(tenantId, s.id);
          await files.purgeMatchVideo({ tenantId, ownerId: s.id });
          await inTenant(tenantId, async (em) => {
            await em.nativeUpdate(
              TrialVideoSessionRow,
              { id: s.id as never },
              { videoState: "purged", objectKey: null, fileId: null },
            );
            await excludeUnlinkedTrialTracks(em, s.id);
          });
          s.videoState = "purged";
        }
        const stillLinked = await inTenant(tenantId, (em) =>
          em.count(TrialVideoTrackRow, { sessionId: s.id as never, candidateId: { $ne: null } }),
        );
        if (
          s.videoState !== "stored" &&
          !stillLinked &&
          s.createdAt.getTime() <= now.getTime() - EMPTY_SESSION_MS
        ) {
          await removeAssessments(tenantId, { sessionId: s.id }, system);
          await purgeBlursOf(tenantId, s.id);
          await files.purgeMatchVideo({ tenantId, ownerId: s.id });
          await inTenant(tenantId, (em) =>
            em.nativeDelete(TrialVideoSessionRow, { id: s.id as never }),
          );
          sessions++;
        }
      }
    } catch (e) {
      warn("trial video retention failed for a tenant", {
        tenant: tenantId,
        error: e instanceof Error ? e.name : "unknown",
      });
    }
  return { purged, sessions };
}
