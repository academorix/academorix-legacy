import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

import { BLUR_ENTITIES } from "../../modules/blur/functions/blur-entities.function";
import type { VideoConsentSnapshot } from "../../modules/consent/functions/consent-snapshot.function";
import { HIGHLIGHT_ENTITIES } from "../../modules/highlights/functions/highlight-entities.function";
import { SEASON_REEL_ENTITIES } from "../../modules/video_analysis/functions/season-reel-entities";
import type { VideoJobKind } from "../../modules/kind/functions/kind-jobs-rules.function";
import { MATCH_DATA_ENTITIES } from "../../modules/video_analysis/functions/match-data-entities";
import { PLATFORM_ENTITIES } from "../../modules/video_analysis/functions/platform-entities";
import { TRIAL_ENTITIES } from "../../modules/trial_day/functions/trial-entities.function";

/*
 * video-analysis' tables (migration 1_video.up.sql), all tenant-owned (RLS ENABLE + FORCE).
 * Structured numbers only: no frames, images, crops, face data or video. The raw video is a
 * private `match_video` file slot in platform/files, referenced by file id + object key.
 */

const ts = () => p.datetime().columnType("timestamptz");
const num = () => p.double().$type<number>().runtimeType("number");

/** One fixture's match under analysis, for one of our teams. */
export const VideoMatchRow = defineEntity({
  name: "VideoMatchRow",
  tableName: "video_matches",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoMatch"),
    ...tenantColumns(),
    fixtureId: publicIdRef("fixture"),
    teamId: publicIdRef("team"),
    sportKey: p.text(),
    teamSide: p.text(),
    startsAt: ts(),
    status: p.text(),
    videoState: p.text(),
    fileId: publicIdRef("file").nullable(),
    objectKey: p.text().nullable(),
    durationS: p.integer().nullable(),
    pitchLengthM: num().fieldName("pitch_length_m").nullable(),
    pitchWidthM: num().fieldName("pitch_width_m").nullable(),
    uploadedAt: ts().nullable(),
    retentionUntil: ts().nullable(),
    /** upload (a coach's file) or session_recording (a recorded session's video, Cameras 2, ACA-2831). */
    source: p.text().default("upload"),
    /** The camera whose recording it is (facilities' id), while a copy is claimed and once filed. */
    sourceCameraId: publicIdRef("venueCamera").nullable(),
    /** The recorded session (scheduling's event), likewise. */
    sourceEventId: publicIdRef("event").nullable(),
    /** A copy of the session's recording is under way since then (a coach's upload waits). */
    copyStartedAt: ts().nullable(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    approvedBy: publicIdRef("user").nullable(),
    approvedAt: ts().nullable(),
  },
});
export type VideoMatch = InferEntity<typeof VideoMatchRow>;

/**
 * One job of video work (a match's analysis, or another kind run remotely): its stage, runner,
 * attempts, compute seconds (GPU or, for the Doha CPU job, CPU) and footage minutes.
 */
export const VideoJobRow = defineEntity({
  name: "VideoJobRow",
  tableName: "video_jobs",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoJob"),
    ...tenantColumns(),
    /** Null for the kinds that have no match (skills, trial day; migration 11). */
    matchId: publicIdRef("videoMatch").nullable(),
    stage: p.text(),
    status: p.text(),
    attempts: p.integer().default(0),
    runner: p.text(),
    // What the job does and the record it works for (migration 11, kind-jobs-rules.ts).
    kind: p.text().$type<VideoJobKind>().default("match"),
    ownerId: p.text().nullable(),
    // Metering per footage minute (migration 11): the footage read and the minutes metered.
    footageSeconds: p.integer().default(0),
    footageMinutes: p.integer().default(0),
    gpuSeconds: p.integer().default(0),
    credits: p.integer().default(0),
    errorCode: p.text().nullable(),
    createdAt: ts(),
    startedAt: ts().nullable(),
    finishedAt: ts().nullable(),
    // The batch runner (migration 7, ADR 0045).
    externalId: p.text().nullable(),
    startedBy: publicIdRef("user").nullable(),
    deadlineAt: ts().nullable(),
    workerSpec: p.json<Record<string, unknown>>().nullable(),
    rosterSnapshot: p.json<RosterSnapshot>().nullable(),
    // Batch job outputs confirmed removed from the bucket (migration 8).
    outputsClearedAt: ts().nullable(),
    // A GPU job's face-blurred input and the blur version it ran on (migration 12, blur-rules.ts).
    blurId: publicIdRef("videoBlur").nullable(),
    blurVersion: p.text().nullable(),
    // The consent read server-side when the job was created and again at its signed start: ids,
    // shirt numbers and a count only (migration 12; consent-snapshot.ts). Read back strictly.
    consentRecord: p.json<VideoConsentSnapshot>().nullable(),
    consentReadAt: ts().nullable(),
  },
});
export type VideoJob = InferEntity<typeof VideoJobRow>;

/** The squad at submit (batch jobs): athlete ids and shirt numbers only, cleared once settled. */
export type RosterSnapshot = { athleteId: string; jersey: number | null }[];

/** A tracked player: team side, OCR shirt number, and the athlete a coach confirmed (if any). */
export const VideoTrackIdentityRow = defineEntity({
  name: "VideoTrackIdentityRow",
  tableName: "video_track_identities",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoTrackIdentity"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    trackId: p.text(),
    teamSide: p.text(),
    role: p.text(),
    shirtNumber: p.integer().nullable(),
    numberConfidence: num(),
    avgXM: num().fieldName("avg_x_m"),
    avgYM: num().fieldName("avg_y_m"),
    athleteId: publicIdRef("athlete").nullable(),
    suggestedAthleteId: publicIdRef("athlete").nullable(),
    confirmedBy: publicIdRef("user").nullable(),
    confirmedAt: ts().nullable(),
  },
});
export type VideoTrackIdentity = InferEntity<typeof VideoTrackIdentityRow>;

/** One detected event (rules first): kind, time, track, pitch position, confidence. */
export const VideoEventRow = defineEntity({
  name: "VideoEventRow",
  tableName: "video_events",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoEvent"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    jobId: publicIdRef("videoJob"),
    kind: p.text(),
    tMs: p.integer().fieldName("t_ms"),
    trackId: p.text().nullable(),
    /** Null when a coach added the event without marking a spot (migration 10). */
    xM: num().fieldName("x_m").nullable(),
    yM: num().fieldName("y_m").nullable(),
    confidence: num(),
    /** detected | coach_corrected | coach_added (migration 9). */
    source: p.text(),
    editedBy: publicIdRef("user").nullable(),
    editedAt: ts().nullable(),
    /** A removed event is hidden for 30 days, then deleted (migration 10). */
    removedAt: ts().nullable(),
    removedBy: publicIdRef("user").nullable(),
    // Match data (`video.analysis.matchData`, migration 13): all null for an event with none.
    /** home | away | unknown: the acting track's team side as the worker read it. */
    side: p.text().nullable(),
    /** The half / quarter the event falls in (`video_match_periods.idx`). */
    period: p.integer().nullable(),
    /** A pass's receiver: one of OUR tracks, never an opponent. */
    receiverTrackId: p.text().nullable(),
    endXM: num().fieldName("end_x_m").nullable(),
    endYM: num().fieldName("end_y_m").nullable(),
    /** forward | backward | lateral against the passer's team's attacking way. */
    direction: p.text().nullable(),
    /** A pass: complete | incomplete. A set piece: retained | lost | shot. */
    outcome: p.text().nullable(),
    /** corner | free_kick | throw_in | penalty | goal_kick | kick_off. */
    setPiece: p.text().nullable(),
    pressers: p.integer().nullable(),
    /** The confidence of the match-data fields above (`confidence` is the event's own). */
    detailConfidence: num().nullable(),
  },
});

export type VideoEvent = InferEntity<typeof VideoEventRow>;

/** One per-player metric from a job; `athleteId` only while the track is linked and consented. */
export const VideoPlayerMetricRow = defineEntity({
  name: "VideoPlayerMetricRow",
  tableName: "video_player_metrics",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoMetric"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    jobId: publicIdRef("videoJob"),
    trackId: p.text(),
    athleteId: publicIdRef("athlete").nullable(),
    metric: p.text(),
    value: num(),
    confidence: num(),
  },
});
export type VideoPlayerMetric = InferEntity<typeof VideoPlayerMetricRow>;

/** One track's heat map (player stats, migration 2): a grid of per-mille shares of its time. */
export const VideoTrackHeatmapRow = defineEntity({
  name: "VideoTrackHeatmapRow",
  tableName: "video_track_heatmaps",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoHeatmap"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    jobId: publicIdRef("videoJob"),
    trackId: p.text(),
    cols: p.integer().fieldName("grid_cols"),
    rows: p.integer().fieldName("grid_rows"),
    cells: p.json<number[]>(),
  },
});
export type VideoTrackHeatmap = InferEntity<typeof VideoTrackHeatmapRow>;

/**
 * One track's (or the ball's, `trackId` "ball") sampled positions (migration 3,
 * `video.studioMoment`): a position every `stepMs` from the start, flat x, y pairs in metres, a
 * null pair while unseen. Positions only, never an image or an athlete id.
 */
export const VideoTrackPathRow = defineEntity({
  name: "VideoTrackPathRow",
  tableName: "video_track_paths",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoTrackPath"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    jobId: publicIdRef("videoJob"),
    trackId: p.text(),
    stepMs: p.integer(),
    xy: p.json<(number | null)[]>(),
  },
});
export type VideoTrackPath = InferEntity<typeof VideoTrackPathRow>;

/**
 * A coach's spoken note on a match (migration 17, `video.matchNote`): which file in platform/files
 * holds the recording (private `match_note` slot, never a URL), how long it is and who recorded it.
 * One per match. No audio, transcript or text is stored here.
 */
export const VideoMatchNoteRow = defineEntity({
  name: "VideoMatchNoteRow",
  tableName: "video_match_notes",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoMatchNote"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    fileId: publicIdRef("file"),
    durationS: p.integer().fieldName("duration_s"),
    recordedBy: publicIdRef("user"),
    recordedAt: ts(),
  },
});
export type VideoMatchNote = InferEntity<typeof VideoMatchNoteRow>;

/** One marked landmark of a calibration: the landmark key and where it is in the video (0..1). */
export interface CalibrationPointJson {
  landmark: string;
  u: number;
  v: number;
}

/** A venue's pitch calibration (migration 2): the landmarks a coach marked, once per venue. */
export const VideoVenueCalibrationRow = defineEntity({
  name: "VideoVenueCalibrationRow",
  tableName: "video_venue_calibrations",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoCalibration"),
    ...tenantColumns(),
    venueKey: p.text(),
    venueLabel: p.text(),
    sportKey: p.text(),
    points: p.json<CalibrationPointJson[]>(),
    pitchLengthM: num().fieldName("pitch_length_m"),
    pitchWidthM: num().fieldName("pitch_width_m"),
    setBy: publicIdRef("user"),
    setAt: ts(),
  },
});
export type VideoVenueCalibration = InferEntity<typeof VideoVenueCalibrationRow>;

export const ENTITIES = [
  VideoMatchRow,
  VideoJobRow,
  VideoTrackIdentityRow,
  VideoEventRow,
  VideoPlayerMetricRow,
  VideoTrackHeatmapRow,
  VideoVenueCalibrationRow,
  VideoTrackPathRow,
  VideoMatchNoteRow,
  ...HIGHLIGHT_ENTITIES,
  ...SEASON_REEL_ENTITIES,
  ...TRIAL_ENTITIES,
  ...BLUR_ENTITIES,
  ...MATCH_DATA_ENTITIES,
  ...PLATFORM_ENTITIES,
];
