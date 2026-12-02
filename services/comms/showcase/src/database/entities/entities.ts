import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * Showcase's tables (spec 059, migration 1). Every one is tenant-owned: tenant filter + RLS
 * ENABLE + FORCE. No image bytes and no URL are ever stored here: a picture is a platform/files id
 * (a media library item, read through the library's consent check), an output is a
 * `showcase_output` file id. Athletes are people ids; no name is stored anywhere in this database
 * (the words of a piece are checked against the roster before they are saved, and a refusal is a
 * count).
 */

const ts = () => p.datetime().columnType("timestamptz");

/** `text[] NOT NULL DEFAULT '{}'` (migration 1): the column's own default, an empty array. */
const emptyTextArray = () => p.array().columnType("text[]").defaultRaw("'{}'");

/** Per language, the piece's words: heading, line, ribbon (empty strings when unused). */
export type WordsJson = Partial<Record<string, string[]>>;
/** Per language, one text (the caption, or the alt text). */
export type TextJson = Partial<Record<string, string>>;

/** One Piece: a layered design rendered into formats and sent to destinations. */
export const PieceRow = defineEntity({
  name: "PieceRow",
  tableName: "pieces",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("showcasePiece"),
    ...tenantColumns(),
    /** clip | collage | photo_set (`ShowcaseKind`). */
    kind: p.text(),
    /** A collage's layout (`ShowcaseCollageLayout`); null for the other kinds. */
    layout: p.text().nullable(),
    title: p.text(),
    formats: p.array().columnType("text[]"),
    languages: p.array().columnType("text[]"),
    destinations: p.array().columnType("text[]"),
    words: p.json<WordsJson>().defaultRaw("'{}'"),
    caption: p.json<TextJson>().defaultRaw("'{}'"),
    altText: p.json<TextJson>().defaultRaw("'{}'"),
    /** Every athlete shown (public ids): inherited from the pictures, plus any the Maker added. */
    athleteIds: emptyTextArray(),
    /** The athletes a picture carries; the Maker can never remove one (requirement 2.2). */
    inheritedAthleteIds: emptyTextArray(),
    noAthletesConfirmed: p.boolean().default(false),
    noAthletesBy: publicIdRef("user").nullable(),
    noAthletesAt: ts().nullable(),
    createdBy: publicIdRef("user").nullable(),
    updatedBy: publicIdRef("user").nullable(),
    createdAt: ts(),
    updatedAt: ts(),
    version: p.integer().default(1),
  },
});

/** One picture a Piece uses: a media library item, kept by id, in order. */
export const PieceSourceRow = defineEntity({
  name: "PieceSourceRow",
  tableName: "piece_sources",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("showcaseSource"),
    ...tenantColumns(),
    pieceId: publicIdRef("showcasePiece"),
    fileId: publicIdRef("file"),
    /** community_media | goal_photo | staff_official_photo (`ShowcaseSourcePurpose`). */
    purpose: p.text(),
    /** The library item's owner record (a post, a goal check-in, a staff member), public id. */
    ownerId: p.text(),
    position: p.integer(),
    /** A clip scene's length in seconds; null for stills. */
    seconds: p.integer().nullable(),
    addedBy: publicIdRef("user").nullable(),
    addedAt: ts(),
    /** Set when the library stopped listing it (taken down, or its consent gone). */
    takenDownAt: ts().nullable(),
  },
});

/** One render: one format of one Piece in one language. Carries ids and the layer list only. */
export const RenderJobRow = defineEntity({
  name: "RenderJobRow",
  tableName: "render_jobs",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("showcaseJob"),
    ...tenantColumns(),
    pieceId: publicIdRef("showcasePiece"),
    format: p.text(),
    language: p.text(),
    /** queued | rendering | done | failed | cancelled | taken_down (`ShowcaseJobState`). */
    state: p.text().default("queued"),
    /** The layer list at queue time: source ids in order, layout, words of this language. */
    spec: p.json<RenderSpecJson>(),
    attempts: p.integer().default(0),
    /** A closed word (`ShowcaseFailure`), never the renderer's own text. */
    failure: p.text().nullable(),
    /** The renderer that ran it (`still`), kept for the queue screen. */
    renderer: p.text().nullable(),
    requestedBy: publicIdRef("user").nullable(),
    /** Counted toward the month's renders (a finished render; a failed one never is). */
    counted: p.boolean().default(false),
    retryAfter: ts().nullable(),
    createdAt: ts(),
    startedAt: ts().nullable(),
    finishedAt: ts().nullable(),
    updatedAt: ts(),
    version: p.integer().default(1),
  },
});

export interface RenderSpecJson {
  kind: string;
  layout: string | null;
  /** The pictures, in order: library file ids, never URLs. */
  sources: {
    sourceId: string;
    fileId: string;
    purpose: string;
    ownerId: string;
    seconds: number | null;
  }[];
  /** heading, line, ribbon in this job's language. */
  words: string[];
  athleteIds: string[];
  noAthletesConfirmed: boolean;
}

/** One rendered file (a photo set makes one per slide). */
export const OutputRow = defineEntity({
  name: "OutputRow",
  tableName: "outputs",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("showcaseOutput"),
    ...tenantColumns(),
    pieceId: publicIdRef("showcasePiece").nullable(),
    jobId: publicIdRef("showcaseJob").nullable(),
    format: p.text(),
    language: p.text(),
    /** A photo set's slide, from 0; 0 for every other format. */
    slide: p.integer().default(0),
    /** The `showcase_output` file in platform/files; null once its objects are gone. */
    fileId: publicIdRef("file").nullable(),
    mime: p.text(),
    sizeBytes: p.integer(),
    /** ready | published | taken_down (`ShowcaseOutputState`). */
    state: p.text().default("ready"),
    athleteCount: p.integer(),
    noAthletesConfirmed: p.boolean(),
    destination: p.text().nullable(),
    publishedAt: ts().nullable(),
    publishedBy: publicIdRef("user").nullable(),
    /**
     * The community post made from it (public id). Kept after a take-down removes the post, so the
     * sweep can still ask whether that post is under review (requirement 6.6).
     */
    communityPostId: p.text().nullable(),
    /** A closed word (`ShowcaseTakedownReason`). */
    takedownReason: p.text().nullable(),
    takenDownAt: ts().nullable(),
    /** Held for a review (requirement 6.6): kept, hidden, with its objects, until it closes. */
    reviewHeldAt: ts().nullable(),
    /** When the last review hold was released; the 30-day window runs from here (CD-19). */
    reviewClosedAt: ts().nullable(),
    /**
     * ACA-683 #8c: a published output hidden from families (its community copies held in files)
     * while it carries a staff photo whose notice is not acknowledged; cleared by itself after.
     */
    noticeHiddenAt: ts().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
    version: p.integer().default(1),
  },
});

/** What an Output carries: each picture and each athlete shown (requirement 5.5). */
export const OutputSourceRow = defineEntity({
  name: "OutputSourceRow",
  tableName: "showcase_output_sources",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("showcaseOutputSource"),
    ...tenantColumns(),
    outputId: publicIdRef("showcaseOutput"),
    /** file | athlete */
    kind: p.text(),
    /** A file id (`fil_…`) or an athlete id (`ath_…`). */
    refId: p.text(),
  },
});

/** A hand-off a take-down still owes (the community post's removal), retried every 15 minutes. */
export const HandoffRow = defineEntity({
  name: "HandoffRow",
  tableName: "handoffs",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("showcaseHandoff"),
    ...tenantColumns(),
    outputId: publicIdRef("showcaseOutput"),
    /** community_remove | files_hide | files_hold | files_release */
    kind: p.text(),
    attempts: p.integer().default(0),
    nextAt: ts(),
    doneAt: ts().nullable(),
    createdAt: ts(),
  },
});

export const ENTITIES = [
  PieceRow,
  PieceSourceRow,
  RenderJobRow,
  OutputRow,
  OutputSourceRow,
  HandoffRow,
];
export type PieceEntity = InferEntity<typeof PieceRow>;
export type PieceSourceEntity = InferEntity<typeof PieceSourceRow>;
export type RenderJobEntity = InferEntity<typeof RenderJobRow>;
export type OutputEntity = InferEntity<typeof OutputRow>;
export type OutputSourceEntity = InferEntity<typeof OutputSourceRow>;
export type HandoffEntity = InferEntity<typeof HandoffRow>;
