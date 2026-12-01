// Academorix file contract:
// Purpose: the Vision data platform's tables (ADR 0080; migration 14_data_platform.up.sql): the tracking store record, the windows, edges and network numbers a recompute stores, the aggregates and the text search entries.
// Boundary: entity definitions only; every table tenant-owned (RLS ENABLE + FORCE); numbers, track ids and short texts, never a frame, image, crop, face or athlete name.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

const ts = () => p.datetime().columnType("timestamptz");
const num = () => p.double().$type<number>().runtimeType("number");
const textArray = () => p.array().columnType("text[]").defaultRaw("'{}'");

/**
 * A match's tracking file (decisions 1 and 3): the `video_tracking` file slot it is in, what it
 * holds, what must leave it and the jobs working on it. The search vector of `video_search_entries`
 * is written and read with SQL only (search.ts), so it is not a property of any entity.
 */
export const VideoTrackingStoreRow = defineEntity({
  name: "VideoTrackingStoreRow",
  tableName: "video_tracking_stores",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoTrackingStore"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    fileId: publicIdRef("file").nullable(),
    sourceJobId: publicIdRef("videoJob"),
    state: p.text(),
    rowCount: p.bigint("number").nullable(),
    sizeBytes: p.bigint("number").nullable(),
    trackIds: textArray(),
    dropTracks: textArray(),
    rewriteJobId: publicIdRef("videoJob").nullable(),
    rewriteAttempts: p.integer().default(0),
    rewriteDueAt: ts().nullable(),
    recomputeWanted: p.boolean().default(false),
    recomputeJobId: publicIdRef("videoJob").nullable(),
    recomputeAttempts: p.integer().default(0),
    recomputedAt: ts().nullable(),
    expiresAt: ts(),
    deletedReason: p.text().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});
export type VideoTrackingStore = InferEntity<typeof VideoTrackingStoreRow>;

/** One per-player number for a 5-minute window of a match (our side's tracks only). */
export const VideoWindowMetricRow = defineEntity({
  name: "VideoWindowMetricRow",
  tableName: "video_window_metrics",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoWindowMetric"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    jobId: publicIdRef("videoJob").nullable(),
    trackId: p.text(),
    startMs: p.integer(),
    metric: p.text(),
    value: num(),
    confidence: num(),
    source: p.text(),
  },
});
export type VideoWindowMetric = InferEntity<typeof VideoWindowMetricRow>;

/** A pass network edge between two of our tracks, per period (0 = the whole match). */
export const VideoPassEdgeRow = defineEntity({
  name: "VideoPassEdgeRow",
  tableName: "video_pass_edges",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoPassEdge"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    jobId: publicIdRef("videoJob").nullable(),
    fromTrackId: p.text(),
    toTrackId: p.text(),
    period: p.integer(),
    passCount: p.integer(),
    source: p.text(),
  },
});
export type VideoPassEdge = InferEntity<typeof VideoPassEdgeRow>;

/** Who played with whom: seconds two of our tracks were on the pitch together, per period. */
export const VideoTogetherEdgeRow = defineEntity({
  name: "VideoTogetherEdgeRow",
  tableName: "video_together_edges",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoTogetherEdge"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    jobId: publicIdRef("videoJob").nullable(),
    aTrackId: p.text(),
    bTrackId: p.text(),
    period: p.integer(),
    seconds: p.integer(),
    source: p.text(),
  },
});
export type VideoTogetherEdge = InferEntity<typeof VideoTogetherEdgeRow>;

/** A pass-network number of one of our tracks, or of the team (no track), per period. */
export const VideoNetworkMetricRow = defineEntity({
  name: "VideoNetworkMetricRow",
  tableName: "video_network_metrics",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoNetworkMetric"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    jobId: publicIdRef("videoJob").nullable(),
    trackId: p.text().nullable(),
    period: p.integer(),
    metric: p.text(),
    value: num(),
    source: p.text(),
  },
});
export type VideoNetworkMetric = InferEntity<typeof VideoNetworkMetricRow>;

/** An approved match's number for a consented player, per period (an aggregate row). */
export const VideoPlayerAggregateRow = defineEntity({
  name: "VideoPlayerAggregateRow",
  tableName: "video_agg_player_match",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoPlayerAggregate"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    teamId: publicIdRef("team"),
    seasonKey: p.text(),
    athleteId: publicIdRef("athlete"),
    sample: p.boolean(),
    period: p.integer(),
    metric: p.text(),
    value: num(),
    confidence: num(),
    refreshedAt: ts(),
  },
});
export type VideoPlayerAggregate = InferEntity<typeof VideoPlayerAggregateRow>;

/** An approved match's number for a consented player, per 5-minute window. */
export const VideoPlayerWindowAggregateRow = defineEntity({
  name: "VideoPlayerWindowAggregateRow",
  tableName: "video_agg_player_window",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoPlayerWindowAggregate"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    teamId: publicIdRef("team"),
    seasonKey: p.text(),
    athleteId: publicIdRef("athlete"),
    sample: p.boolean(),
    startMs: p.integer(),
    metric: p.text(),
    value: num(),
    confidence: num(),
    refreshedAt: ts(),
  },
});
export type VideoPlayerWindowAggregate = InferEntity<typeof VideoPlayerWindowAggregateRow>;

/** An approved match's number for the team (the players measured), per period. */
export const VideoTeamAggregateRow = defineEntity({
  name: "VideoTeamAggregateRow",
  tableName: "video_agg_team_match",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoTeamAggregate"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    teamId: publicIdRef("team"),
    seasonKey: p.text(),
    sample: p.boolean(),
    period: p.integer(),
    metric: p.text(),
    value: num(),
    players: p.integer(),
    refreshedAt: ts(),
  },
});
export type VideoTeamAggregate = InferEntity<typeof VideoTeamAggregateRow>;

/** A season's figure for a player (athlete set) or the team: matches, total, best, average. */
export const VideoSeasonAggregateRow = defineEntity({
  name: "VideoSeasonAggregateRow",
  tableName: "video_agg_season",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoSeasonAggregate"),
    ...tenantColumns(),
    seasonKey: p.text(),
    teamId: publicIdRef("team"),
    athleteId: publicIdRef("athlete").nullable(),
    sample: p.boolean(),
    metric: p.text(),
    matches: p.integer(),
    total: num(),
    best: num(),
    average: num(),
    refreshedAt: ts(),
  },
});
export type VideoSeasonAggregate = InferEntity<typeof VideoSeasonAggregateRow>;

/**
 * One text search entry (decision 6): the text of an event, a tagged moment, a playlist or a
 * playlist item, its time window, our track and the athlete it was linked to. Its text vector lives
 * in the same row and is written and read by SQL only (search.ts).
 */
export const VideoSearchEntryRow = defineEntity({
  name: "VideoSearchEntryRow",
  tableName: "video_search_entries",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("videoSearchEntry"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    teamId: publicIdRef("team"),
    sourceKind: p.text(),
    sourceId: p.text(),
    tMs: p.integer().fieldName("t_ms"),
    durationMs: p.integer(),
    trackId: p.text().nullable(),
    athleteId: publicIdRef("athlete").nullable(),
    body: p.text(),
    embedder: p.text(),
    createdAt: ts(),
  },
});
export type VideoSearchEntry = InferEntity<typeof VideoSearchEntryRow>;

export const PLATFORM_ENTITIES = [
  VideoTrackingStoreRow,
  VideoWindowMetricRow,
  VideoPassEdgeRow,
  VideoTogetherEdgeRow,
  VideoNetworkMetricRow,
  VideoPlayerAggregateRow,
  VideoPlayerWindowAggregateRow,
  VideoTeamAggregateRow,
  VideoSeasonAggregateRow,
  VideoSearchEntryRow,
];
