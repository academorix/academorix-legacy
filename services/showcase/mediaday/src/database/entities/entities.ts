import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * mediaday's tables. All tenant-owned: tenant filter + RLS ENABLE + FORCE (migrations 1 and 4). Files
 * are platform/files ids (no bytes, no URL); the athlete is a people id (no cross-service key).
 * There is no prompt column: the method is a product-owned constant (`PORTRAIT_METHOD`).
 */

const ts = () => p.datetime().columnType("timestamptz");

/** One portrait job: a reference photo and kit photos in, a portrait file out. */
export const PortraitJobRow = defineEntity({
  name: "PortraitJobRow",
  tableName: "portrait_jobs",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("mediadayPortrait"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    requestedBy: publicIdRef("user").nullable(),
    /** queued | running | succeeded | failed | cancelled (`PortraitStatus` in @academorix/domain) */
    status: p.text().default("queued"),
    provider: p.text().default("fake"),
    /** The product's method id, e.g. `studio-v1`. */
    method: p.text(),
    referenceFileId: publicIdRef("file"),
    /** Public file ids (`fil_…`), 1 to 6. */
    kitFileIds: p.array().columnType("text[]"),
    resultFileId: publicIdRef("file").nullable(),
    providerRef: p.text().nullable(),
    /** A closed word (see `failure.ts`), never the provider's own error text. */
    failureCode: p.text().nullable(),
    attempts: p.integer().default(0),
    /**
     * The AI credits the succeeded portrait was charged (MD-8, migration 2); null until it was
     * metered, and for a job that never succeeded (a failed attempt is never charged).
     */
    credits: p.integer().nullable(),
    /** What the provider reported for the succeeded portrait, micro-US$ (migration 3): the sweep's cost. */
    costMicros: p.integer().nullable(),
    /** A retry waits until this instant (backoff: attempts minutes after a failed attempt). */
    retryAfter: ts().nullable(),
    /** The team set the job was made for (migration 4); its kit photos are then the academy look's. */
    setId: publicIdRef("mediadaySet").nullable(),
    createdAt: ts(),
    startedAt: ts().nullable(),
    finishedAt: ts().nullable(),
    updatedAt: ts(),
    version: p.integer().default(1),
  },
});

/** One status change of a job. Append-only: no endpoint updates or deletes a row. */
export const PortraitEventRow = defineEntity({
  name: "PortraitEventRow",
  tableName: "portrait_events",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("mediadayPortraitEvent"),
    ...tenantColumns(),
    jobId: publicIdRef("mediadayPortrait"),
    fromStatus: p.text().nullable(),
    toStatus: p.text(),
    at: ts(),
    /** The person who caused it; null for the worker and after the account was erased. */
    actorId: publicIdRef("user").nullable(),
  },
});

// --- Media day sets (ACA-867 slice 1, migration 4). Closed words: `mediaday-set.ts` in @academorix/domain.

/** One version of the academy look. Append-only: a change is a new version. */
export const LookVersionRow = defineEntity({
  name: "LookVersionRow",
  tableName: "look_versions",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("mediadayLook"),
    ...tenantColumns(),
    version: p.integer(),
    /** glow | grey | white | dusk (`MediadayStudioLook`) */
    studioLook: p.text(),
    /** arms_crossed | hands_behind | ball_under_arm (`MediadayPose`) */
    pose: p.text(),
    minAge: p.integer(),
    /** Kit photos: platform/files ids of objects, never a person. */
    shirtFileId: publicIdRef("file").nullable(),
    crestFileId: publicIdRef("file").nullable(),
    tracksuitFileId: publicIdRef("file").nullable(),
    /** pending | sharp | too_blurry | has_person (`MediadayKitCheck`); null without the photo. */
    shirtCheck: p.text().nullable(),
    crestCheck: p.text().nullable(),
    tracksuitCheck: p.text().nullable(),
    /** checking | in_use | refused | superseded (`MediadayLookStatus`) */
    status: p.text(),
    createdBy: publicIdRef("user").nullable(),
    createdAt: ts(),
  },
});

/** One run of portraits for one team; pins the look version it started with. */
export const TeamSetRow = defineEntity({
  name: "TeamSetRow",
  tableName: "team_sets",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("mediadaySet"),
    ...tenantColumns(),
    teamId: publicIdRef("team"),
    lookVersionId: publicIdRef("mediadayLook"),
    /** The effective pose frozen at start (`effectivePose`). */
    pose: p.text(),
    /** preparing | making | in_review | with_families | finished | stopped (`MediadaySetStatus`) */
    status: p.text(),
    startedBy: publicIdRef("user").nullable(),
    startedAt: ts().nullable(),
    sentAt: ts().nullable(),
    /** When the set ended (finished or stopped): the reference photos' retention runs from it. */
    finishedAt: ts().nullable(),
    /**
     * The day the set is planned to run (`YYYY-MM-DD`), or null. A scheduled set holds its members'
     * reference photos only while this is at most 60 days away, or for 60 days after it was created
     * when there is none (`setHoldsReferencePhotos`, CTO 2 Dec 2026).
     */
    startsOn: p.date().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
    version: p.integer(),
  },
});

/** One athlete in one set. Readiness is computed on every read (`mediadayReadiness`), never stored. */
export const SetMemberRow = defineEntity({
  name: "SetMemberRow",
  tableName: "set_members",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("mediadaySetMember"),
    ...tenantColumns(),
    setId: publicIdRef("mediadaySet"),
    athleteId: publicIdRef("athlete"),
    included: p.boolean().default(true),
    /** A closed word (`MediadayLeftOutReason`), or null. */
    leftOutReason: p.text().nullable(),
    jobId: publicIdRef("mediadayPortrait").nullable(),
    tries: p.integer(),
    createdAt: ts(),
  },
});

/** An athlete's reference photo: a platform/files id (portrait_reference), never a URL or bytes. */
export const ReferencePhotoRow = defineEntity({
  name: "ReferencePhotoRow",
  tableName: "reference_photos",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("mediadayReferencePhoto"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    fileId: publicIdRef("file"),
    /** family | venue (`MediadayReferenceSource`) */
    source: p.text(),
    addedBy: publicIdRef("user").nullable(),
    addedAt: ts(),
    removedAt: ts().nullable(),
  },
});

/** The one AI portrait ask an athlete's family gets: never a second one, never a reminder. */
export const AiPortraitAskRow = defineEntity({
  name: "AiPortraitAskRow",
  tableName: "ai_portrait_asks",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("mediadayAsk"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    setId: publicIdRef("mediadaySet").nullable(),
    askedBy: publicIdRef("user").nullable(),
    askedAt: ts(),
  },
});

/** Who accepted that Media day photos are processed in the UAE. Append-only (a trigger enforces it). */
export const ProcessingAcceptanceRow = defineEntity({
  name: "ProcessingAcceptanceRow",
  tableName: "processing_acceptances",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("mediadayProcessingAcceptance"),
    ...tenantColumns(),
    acceptedBy: publicIdRef("user").nullable(),
    acceptedAt: ts(),
    textVersion: p.text(),
    /** Always `uae` (`MediadayProcessingRegion`). */
    region: p.text(),
  },
});

export const ENTITIES = [
  PortraitJobRow,
  PortraitEventRow,
  LookVersionRow,
  TeamSetRow,
  SetMemberRow,
  ReferencePhotoRow,
  AiPortraitAskRow,
  ProcessingAcceptanceRow,
];
export type PortraitJobEntity = InferEntity<typeof PortraitJobRow>;
export type PortraitEventEntity = InferEntity<typeof PortraitEventRow>;
export type LookVersionEntity = InferEntity<typeof LookVersionRow>;
export type TeamSetEntity = InferEntity<typeof TeamSetRow>;
export type SetMemberEntity = InferEntity<typeof SetMemberRow>;
export type ReferencePhotoEntity = InferEntity<typeof ReferencePhotoRow>;
export type AiPortraitAskEntity = InferEntity<typeof AiPortraitAskRow>;
export type ProcessingAcceptanceEntity = InferEntity<typeof ProcessingAcceptanceRow>;
