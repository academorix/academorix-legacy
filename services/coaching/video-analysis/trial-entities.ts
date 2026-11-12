import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * Trial-day assessment from video (video.trialDay; migration 31_trial_day.up.sql), all
 * tenant-owned (RLS ENABLE + FORCE). Rows only: the raw video is a private `match_video` slot owned
 * by the session, the clips private `trial_clip` slots owned by the assessment (file ids, never a
 * URL or bytes). Trialists are people's trial candidates, referenced by id; no name is stored.
 */

const ts = () => p.datetime().columnType("timestamptz");
const num = () => p.double().$type<number>().runtimeType("number");

export interface TrialMoment {
  kind: string;
  tMs: number;
  trackId: string | null;
  confidence: number;
}

/** One trial session's footage: its upload, analysis status and raw-video retention. */
export const TrialVideoSessionRow = defineEntity({
  name: "TrialVideoSessionRow",
  tableName: "video_trial_sessions",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoTrialSession"),
    ...tenantColumns(),
    slotId: publicIdRef("trialSlot"),
    teamId: publicIdRef("team"),
    sportKey: p.text(),
    startsAt: ts(),
    status: p.text(),
    videoState: p.text(),
    fileId: publicIdRef("file").nullable(),
    objectKey: p.text().nullable(),
    durationS: p.integer().nullable(),
    runner: p.text().nullable(),
    gpuSeconds: p.integer().default(0),
    credits: p.integer().default(0),
    errorCode: p.text().nullable(),
    moments: p.json<TrialMoment[]>(),
    uploadedAt: ts().nullable(),
    retentionUntil: ts().nullable(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
  },
});
export type TrialVideoSession = InferEntity<typeof TrialVideoSessionRow>;

/** One tracked person in trial footage: bib number and the trialist staff linked (if any). */
export const TrialVideoTrackRow = defineEntity({
  name: "TrialVideoTrackRow",
  tableName: "video_trial_tracks",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoTrialTrack"),
    ...tenantColumns(),
    sessionId: publicIdRef("videoTrialSession"),
    trackId: p.text(),
    role: p.text(),
    bibNumber: p.integer().nullable(),
    numberConfidence: num(),
    candidateId: publicIdRef("trialCandidate").nullable(),
    linkedBy: publicIdRef("user").nullable(),
    linkedAt: ts().nullable(),
  },
});
export type TrialVideoTrack = InferEntity<typeof TrialVideoTrackRow>;

/** One per-track metric from the session's analysis, with its confidence. */
export const TrialVideoMetricRow = defineEntity({
  name: "TrialVideoMetricRow",
  tableName: "video_trial_metrics",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoTrialMetric"),
    ...tenantColumns(),
    sessionId: publicIdRef("videoTrialSession"),
    trackId: p.text(),
    metric: p.text(),
    value: num(),
    confidence: num(),
  },
});
export type TrialVideoMetric = InferEntity<typeof TrialVideoMetricRow>;

/** One trialist's assessment: their clips and when they (and the stats) are deleted. */
export const TrialAssessmentRow = defineEntity({
  name: "TrialAssessmentRow",
  tableName: "video_trial_assessments",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoTrialAssessment"),
    ...tenantColumns(),
    sessionId: publicIdRef("videoTrialSession"),
    candidateId: publicIdRef("trialCandidate"),
    trackId: p.text(),
    status: p.text(),
    runner: p.text(),
    clipCount: p.integer().default(0),
    blurredTracks: p.integer().default(0),
    errorCode: p.text().nullable(),
    purgeAt: ts(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
  },
});
export type TrialAssessment = InferEntity<typeof TrialAssessmentRow>;

/** One clip of a trialist's assessment (everyone but the trialist blurred). */
export const TrialClipRow = defineEntity({
  name: "TrialClipRow",
  tableName: "video_trial_clips",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoTrialClip"),
    ...tenantColumns(),
    assessmentId: publicIdRef("videoTrialAssessment"),
    ord: p.integer(),
    kind: p.text(),
    eventTMs: p.integer().fieldName("event_t_ms"),
    startMs: p.integer(),
    endMs: p.integer(),
    fileId: publicIdRef("file").nullable(),
    blurredTracks: p.integer().default(0),
    untrackedBlurred: p.integer().default(0),
    wholeBlurs: p.integer().default(0),
  },
});
export type TrialClip = InferEntity<typeof TrialClipRow>;

/** The academy's retention for a closed trial's clips and stats. */
export const TrialVideoSettingsRow = defineEntity({
  name: "TrialVideoSettingsRow",
  tableName: "video_trial_settings",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    retentionDays: p.integer(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

export const TRIAL_ENTITIES = [
  TrialVideoSessionRow,
  TrialVideoTrackRow,
  TrialVideoMetricRow,
  TrialAssessmentRow,
  TrialClipRow,
  TrialVideoSettingsRow,
];
