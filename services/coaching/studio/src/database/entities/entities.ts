import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import type { PlanChangeNote } from "@academorix/domain";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * studio's tables. All tenant-owned (RLS ENABLE + FORCE). Team items carry the team node's
 * `scope_path` (checked against the caller's grants); personal items (no team) are the owner's.
 * Nothing is ever deleted: `archived_at`.
 */

const ts = () => p.datetime().columnType("timestamptz");

/** A tactics board / drill diagram. `content` is the versioned board schema (zod). */
export const BoardRow = defineEntity({
  name: "BoardRow",
  tableName: "studio_boards",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("board"),
    ...tenantColumns(),
    teamId: p.text().nullable(),
    scopePath: p.text().nullable(),
    title: p.text(),
    sportKey: p.text(),
    ownerUserId: publicIdRef("user"),
    content: p.json<Record<string, unknown>>(),
    /** Athlete ids with a token on the board (for "My role"). */
    athleteIds: p.json<string[]>(),
    sharedWithAthletes: p.boolean(),
    drillId: p.text().nullable(),
    /** studio | video (opened from a match video moment: never shared with athletes). */
    origin: p.text().default("studio"),
    version: p.integer(),
    updatedAt: ts(),
    archivedAt: ts().nullable(),
  },
});

/** A drill: `own` (its owner), `academy` (admins edit), `template` (read-only). */
export const DrillRow = defineEntity({
  name: "DrillRow",
  tableName: "drills",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("drill"),
    ...tenantColumns(),
    sportKey: p.text(),
    source: p.text(),
    ownerUserId: p.text().nullable(),
    boardId: p.text().nullable(),
    title: p.text(),
    category: p.text(),
    /** The rest of the DrillDraft (objective, duration, intensity, players, lists). */
    draft: p.json<Record<string, unknown>>(),
    /** Who changed it last ("edited by"); null for drills saved before it was kept. */
    updatedBy: p.text().nullable(),
    updatedByName: p.text().nullable(),
    version: p.integer(),
    updatedAt: ts(),
    archivedAt: ts().nullable(),
  },
});

/** A session plan (warm-up → drills → game → cool-down). */
export const PlanRow = defineEntity({
  name: "PlanRow",
  tableName: "session_plans",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("sessionPlan"),
    ...tenantColumns(),
    teamId: p.text().nullable(),
    scopePath: p.text().nullable(),
    title: p.text(),
    sportKey: p.text(),
    eventId: p.text().nullable(),
    ownerUserId: publicIdRef("user"),
    content: p.json<Record<string, unknown>>(),
    /** Who saves took out of the groups (PlanChangeNote, newest first); null before the first. */
    changeNotes: p.json<PlanChangeNote[]>().nullable(),
    version: p.integer(),
    updatedAt: ts(),
    archivedAt: ts().nullable(),
  },
});

/** A match-day lineup (formation slots, bench, captain, set pieces). */
export const LineupRow = defineEntity({
  name: "LineupRow",
  tableName: "lineups",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("lineup"),
    ...tenantColumns(),
    teamId: p.text(),
    scopePath: p.text(),
    title: p.text(),
    sportKey: p.text(),
    eventId: p.text().nullable(),
    surfaceId: p.text().nullable(),
    ownerUserId: publicIdRef("user"),
    content: p.json<Record<string, unknown>>(),
    athleteIds: p.json<string[]>(),
    sharedWithAthletes: p.boolean(),
    version: p.integer(),
    updatedAt: ts(),
    archivedAt: ts().nullable(),
  },
});

/** Coach-safe medical status per athlete (from `medical-status-changed`). */
export const MedicalRow = defineEntity({
  name: "MedicalRow",
  tableName: "athlete_medical_status",
  filters: tenantFilters(),
  properties: {
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    ...tenantColumns(),
    status: p.text(),
    statusNote: p.text().nullable(),
    clearance: p.text(),
    updatedAt: ts(),
  },
});

/**
 * A Live Board's merged Yjs state (spec 047 Phase 2), keyed by the board's own id. Written only
 * by `saveStudioBoardDocument` (studio-sync), which merges — never replaces — the stored state.
 */
export const BoardDocumentRow = defineEntity({
  name: "BoardDocumentRow",
  tableName: "board_documents",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("board"),
    ...tenantColumns(),
    ydocState: p.blob(),
    sizeBytes: p.integer(),
    /** `studio_boards.version` when this state was last projected to `content`. */
    boardVersion: p.integer(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

/** One shape of an academy formation, as `history` keeps it. */
export interface FormationShape {
  version: number;
  name: string;
  area: string;
  slots: { id: string; role: string; depth: number; lateral: number }[];
}

/**
 * An academy formation (row 2.67) beside the built-in library. Every edit bumps `version` and
 * pushes the previous shape onto `history`, so a lineup pinned to an older version still renders.
 */
export const FormationRow = defineEntity({
  name: "FormationRow",
  tableName: "studio_formations",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("studioFormation"),
    ...tenantColumns(),
    sportKey: p.text(),
    format: p.text(),
    name: p.text(),
    area: p.text(),
    phase: p.text(),
    slots: p.json<FormationShape["slots"]>(),
    history: p.json<FormationShape[]>(),
    ownerUserId: publicIdRef("user"),
    version: p.integer(),
    updatedAt: ts(),
    /** Archived formations leave the list; lineups that use one keep rendering it. */
    archivedAt: ts().nullable(),
  },
});

/** One tagged shot / event on an event map (row 12.24). Undo voids it; nothing is deleted. */
export const MapEventRow = defineEntity({
  name: "MapEventRow",
  tableName: "map_events",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("mapEvent"),
    ...tenantColumns(),
    teamId: p.text(),
    scopePath: p.text(),
    sportKey: p.text(),
    sessionId: p.text(),
    athleteId: publicIdRef("athlete"),
    kind: p.text(),
    /** Court-normalised `{x, y}` (0..1) on the sport's event-map surface. */
    fromPoint: p.json<{ x: number; y: number }>(),
    target: p.text().nullable(),
    result: p.text(),
    tMs: p.integer(),
    period: p.integer().nullable(),
    taggedBy: publicIdRef("user"),
    createdAt: ts(),
    voidedAt: ts().nullable(),
  },
});

/**
 * A prop asset (row 12.25): a kit, ball, cones or trophy made by an image→3D provider from a
 * reference image of the object. Both files are platform/files slots owned by the prop's id.
 */
export const StudioPropRow = defineEntity({
  name: "StudioPropRow",
  tableName: "studio_props",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("studioProp"),
    ...tenantColumns(),
    kind: p.text(),
    name: p.text(),
    provider: p.text(),
    providerRef: p.text(),
    imageFileId: publicIdRef("file"),
    modelFileId: publicIdRef("file"),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    archivedAt: ts().nullable(),
  },
});

/** A curriculum (row 2.34): ordered units of library drills for a sport / level / age group. */
export const CurriculumRow = defineEntity({
  name: "CurriculumRow",
  tableName: "curricula",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("curriculum"),
    ...tenantColumns(),
    sportKey: p.text(),
    title: p.text(),
    /** "" = every level. */
    level: p.text(),
    /** "" = every age group. */
    ageGroup: p.text(),
    /** draft | published */
    status: p.text(),
    /** CurriculumContent: summary and units (each an ordered list of drill ids). */
    content: p.json<Record<string, unknown>>(),
    updatedBy: publicIdRef("user"),
    updatedByName: p.text(),
    version: p.integer(),
    updatedAt: ts(),
    archivedAt: ts().nullable(),
  },
});

/**
 * A team's season plan for one season (rows 32-34): phases and week themes / notes. One row per
 * team + season key; every edit bumps `version` (optimistic lock).
 */
export const SeasonPlanRow = defineEntity({
  name: "SeasonPlanRow",
  tableName: "studio_season_plans",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("seasonPlan"),
    ...tenantColumns(),
    teamId: p.text(),
    scopePath: p.text(),
    /** Schedule's season id, or `dates:<startsOn>`. */
    seasonKey: p.text(),
    seasonName: p.text(),
    startsOn: p.text(),
    endsOn: p.text(),
    /** SeasonPlanContent: phases and weeks. */
    content: p.json<Record<string, unknown>>(),
    version: p.integer(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

/** One saved version of a board (row 5, version history): the board as that save left it. */
export const BoardVersionRow = defineEntity({
  name: "BoardVersionRow",
  tableName: "studio_board_versions",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("boardVersion"),
    ...tenantColumns(),
    boardId: publicIdRef("board"),
    version: p.integer(),
    title: p.text(),
    content: p.json<Record<string, unknown>>(),
    /** save | live | restore */
    source: p.text(),
    savedBy: publicIdRef("user"),
    savedByName: p.text(),
    savedAt: ts(),
  },
});

export const ENTITIES = [
  BoardRow,
  DrillRow,
  PlanRow,
  LineupRow,
  MedicalRow,
  BoardDocumentRow,
  FormationRow,
  MapEventRow,
  StudioPropRow,
  CurriculumRow,
  SeasonPlanRow,
  BoardVersionRow,
];
export type StudioPropEntity = InferEntity<typeof StudioPropRow>;
export type CurriculumEntity = InferEntity<typeof CurriculumRow>;
export type FormationEntity = InferEntity<typeof FormationRow>;
export type Board = InferEntity<typeof BoardRow>;
export type DrillEntity = InferEntity<typeof DrillRow>;
export type Plan = InferEntity<typeof PlanRow>;
export type LineupEntity = InferEntity<typeof LineupRow>;
export type MapEventEntity = InferEntity<typeof MapEventRow>;
export type SeasonPlanEntity = InferEntity<typeof SeasonPlanRow>;
export type BoardVersionEntity = InferEntity<typeof BoardVersionRow>;
