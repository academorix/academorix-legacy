import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * Player highlight reels (video.highlights; migration 30_highlights.up.sql), all tenant-owned
 * (RLS ENABLE + FORCE). Rows only: the clips and the reel are private platform/files slots
 * (`highlight_clip` / `highlight_reel`) referenced by file id, never a URL or bytes.
 */

const ts = () => p.datetime().columnType("timestamptz");

/** One featured player's reel from one analysed match. */
export const HighlightReelRow = defineEntity({
  name: "HighlightReelRow",
  tableName: "video_highlight_reels",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("highlightReel"),
    ...tenantColumns(),
    matchId: publicIdRef("videoMatch"),
    athleteId: publicIdRef("athlete"),
    trackId: p.text(),
    status: p.text(),
    runner: p.text(),
    reelFileId: publicIdRef("file").nullable(),
    clipCount: p.integer().default(0),
    durationMs: p.integer().default(0),
    blurredTracks: p.integer().default(0),
    version: p.integer().default(1),
    errorCode: p.text().nullable(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    decidedBy: publicIdRef("user").nullable(),
    decidedAt: ts().nullable(),
    retentionUntil: ts().nullable(),
  },
});
export type HighlightReel = InferEntity<typeof HighlightReelRow>;

/** One clip of a reel: its window around one moment and its blurred file. */
export const HighlightClipRow = defineEntity({
  name: "HighlightClipRow",
  tableName: "video_highlight_clips",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("highlightClip"),
    ...tenantColumns(),
    reelId: publicIdRef("highlightReel"),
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
export type HighlightClip = InferEntity<typeof HighlightClipRow>;

/** An athlete featured in, or left visible in, a reel (each one's consent is re-checked). */
export const HighlightPersonRow = defineEntity({
  name: "HighlightPersonRow",
  tableName: "video_highlight_people",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("highlightPerson"),
    ...tenantColumns(),
    reelId: publicIdRef("highlightReel"),
    athleteId: publicIdRef("athlete"),
    role: p.text(),
  },
});
export type HighlightPerson = InferEntity<typeof HighlightPersonRow>;

export const HIGHLIGHT_ENTITIES = [HighlightReelRow, HighlightClipRow, HighlightPersonRow];
