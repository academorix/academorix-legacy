import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * mediaday's tables. Both tenant-owned: tenant filter + RLS ENABLE + FORCE (migration 1). Files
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

export const ENTITIES = [PortraitJobRow, PortraitEventRow];
export type PortraitJobEntity = InferEntity<typeof PortraitJobRow>;
export type PortraitEventEntity = InferEntity<typeof PortraitEventRow>;
