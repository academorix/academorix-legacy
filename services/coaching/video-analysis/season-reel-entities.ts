import type {
  SeasonReelAwards,
  SeasonReelHighlightSource,
  SeasonReelMoment,
  SeasonReelSessions,
} from "@academorix/domain";
import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * The season in review reel (L-C1, ACA-1452; `video.seasonReel`; migration 13_season_reels), all
 * tenant-owned (RLS ENABLE + FORCE). A reel is a record, never a video file: the numbers of a
 * child's season and the ids of the approved highlight reels it links to (each played through the
 * highlight reel's own five-minute link, its consent re-checked then). The decisions table is the
 * consent record: append-only (a trigger refuses UPDATE, and DELETE outside tenant erasure).
 */

const ts = () => p.datetime().columnType("timestamptz");

/** What a made reel holds: a child's own records, nothing about another child. */
export interface SeasonReelContent {
  academyName: string;
  seasonName: string;
  sessions: SeasonReelSessions;
  awards: SeasonReelAwards;
  moments: SeasonReelMoment[];
  /** Approved highlight reels at the time it was made; re-checked against consent on every read. */
  highlights: SeasonReelHighlightSource[];
}

/** One child's reel for one season. */
export const SeasonReelRow = defineEntity({
  name: "SeasonReelRow",
  tableName: "video_season_reels",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("seasonReel"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    seasonId: p.text(),
    seasonEndsOn: p.text(),
    /** making | ready | failed */
    status: p.text(),
    content: p.json<SeasonReelContent>().nullable(),
    errorCode: p.text().nullable(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    readyAt: ts().nullable(),
    retentionUntil: ts(),
  },
});
export type SeasonReel = InferEntity<typeof SeasonReelRow>;

/** One decision on a child's reels: agreed or withdrawn, by whom and when (append-only). */
export const SeasonReelConsentRow = defineEntity({
  name: "SeasonReelConsentRow",
  tableName: "video_season_reel_consents",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("seasonReelConsent"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    /** agreed | withdrawn */
    decision: p.text(),
    /** guardian | adult_self */
    deciderRole: p.text(),
    decidedBy: publicIdRef("user"),
    /** The decider's display name at the time (shown to the child's guardians only). */
    decidedByName: p.text(),
    textVersion: p.text().nullable(),
    decidedAt: ts(),
  },
});
export type SeasonReelConsent = InferEntity<typeof SeasonReelConsentRow>;

export const SEASON_REEL_ENTITIES = [SeasonReelRow, SeasonReelConsentRow];
