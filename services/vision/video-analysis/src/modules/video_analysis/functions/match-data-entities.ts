import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * Match data for the Vision analytics (`video.analysis.matchData`, ACA-2829; migration
 * 13_match_data.up.sql), all tenant-owned (RLS ENABLE + FORCE). Positions, times, counts and
 * confidences only: no frame, crop, face, image embedding or athlete id. The event columns the
 * feature adds live on `VideoEventRow` (entities.ts).
 */

const ts = () => p.datetime().columnType("timestamptz");
const num = () => p.double().$type<number>().runtimeType("number");

/**
 * One half / quarter of a match in video time. `source`: `coach` (marks a coach set, or the marks
 * the worker was told) or `detected` (the worker found the break; a coach confirms it by marking
 * the periods themselves).
 */
export const VideoMatchPeriodRow = defineEntity({
  name: "VideoMatchPeriodRow",
  tableName: "video_match_periods",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoMatchPeriod"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    idx: p.integer(),
    startMs: p.integer(),
    endMs: p.integer(),
    source: p.text(),
    confidence: num(),
    setBy: publicIdRef("user").nullable(),
    setAt: ts().nullable(),
  },
});
export type VideoMatchPeriod = InferEntity<typeof VideoMatchPeriodRow>;

/**
 * One per-player number for one period (1..8) or the whole match (0). Our side's tracks only. The
 * pipeline's own analytics data: never a development reading (`VideoPlayerMetricRow` holds those).
 */
export const VideoPeriodMetricRow = defineEntity({
  name: "VideoPeriodMetricRow",
  tableName: "video_period_metrics",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoPeriodMetric"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    jobId: publicIdRef("videoJob"),
    trackId: p.text(),
    period: p.integer(),
    metric: p.text(),
    value: num(),
    confidence: num(),
  },
});
export type VideoPeriodMetric = InferEntity<typeof VideoPeriodMetricRow>;

/** A coach's tag: a sport preset key or the coach's own name, and a theme colour. */
export const VideoTagRow = defineEntity({
  name: "VideoTagRow",
  tableName: "video_tags",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoTag"),
    ...tenantColumns(),
    sportKey: p.text(),
    presetKey: p.text().nullable(),
    name: p.text().nullable(),
    colour: p.text(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    archivedAt: ts().nullable(),
  },
});
export type VideoTag = InferEntity<typeof VideoTagRow>;

/** A tag put on a moment of a match: a clip window, optionally on an event and one of our tracks. */
export const VideoTagMarkRow = defineEntity({
  name: "VideoTagMarkRow",
  tableName: "video_tag_marks",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoTagMark"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    tagId: publicIdRef("videoTag"),
    tMs: p.integer().fieldName("t_ms"),
    durationMs: p.integer(),
    eventId: publicIdRef("videoEvent").nullable(),
    trackId: p.text().nullable(),
    note: p.text().nullable(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
  },
});
export type VideoTagMark = InferEntity<typeof VideoTagMarkRow>;

/** A coach's playlist of tagged moments of one match. Coach only: never shared with a family. */
export const VideoPlaylistRow = defineEntity({
  name: "VideoPlaylistRow",
  tableName: "video_playlists",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoPlaylist"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    title: p.text(),
    note: p.text().nullable(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
  },
});
export type VideoPlaylist = InferEntity<typeof VideoPlaylistRow>;

/** One tagged moment in a playlist, in order, with an optional note. */
export const VideoPlaylistItemRow = defineEntity({
  name: "VideoPlaylistItemRow",
  tableName: "video_playlist_items",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoPlaylistItem"),
    ...tenantColumns(),
    playlistId: publicIdRef("videoPlaylist"),
    markId: publicIdRef("videoTagMark"),
    position: p.integer(),
    note: p.text().nullable(),
  },
});
export type VideoPlaylistItem = InferEntity<typeof VideoPlaylistItemRow>;

export const MATCH_DATA_ENTITIES = [
  VideoMatchPeriodRow,
  VideoPeriodMetricRow,
  VideoTagRow,
  VideoTagMarkRow,
  VideoPlaylistRow,
  VideoPlaylistItemRow,
];
