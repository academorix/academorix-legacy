import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

const ts = () => p.datetime().columnType("timestamptz");

export const FileRow = defineEntity({
  name: "FileRow",
  tableName: "files",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("file"),
    ...tenantColumns(),
    purpose: p.text(),
    ownerId: p.text().nullable(),
    name: p.text(),
    mime: p.text(),
    /** Up to 8 GB for a match video: a 64-bit column, read as a JS number (safe below 2^53). */
    sizeBytes: p.bigint("number"),
    sha256: p.text().nullable(),
    /** Voice notes only (`purpose: "message"`, audio): the recording's length in seconds. */
    durationSeconds: p.integer().nullable(),
    /** A website picture's size (its largest derived width), set by `derive.ts`; else null. */
    width: p.integer().nullable(),
    height: p.integer().nullable(),
    objectKey: p.text(),
    status: p.text(),
    uploadedBy: publicIdRef("user"),
    /** The requestUpload Idempotency-Key, so a retry finds this pending row (cache replay is best effort). */
    requestKey: p.text().nullable(),
    readers: p.array().columnType("text[]").defaultRaw("'{}'"),
    /** Derived image sizes written under `<objectKey>/v/<size>` (`derive.ts`). */
    variants: p.array().columnType("text[]").defaultRaw("'{}'"),
    createdAt: ts(),
    uploadedAt: ts().nullable(),
    scannedAt: ts().nullable(),
    /** ACA-893: taken down from the media library; signed for nobody from then on. */
    hiddenAt: ts().nullable(),
    /** ACA-893: the library item this file was copied from (a take-down reaches the copy). */
    mediaSourceId: publicIdRef("file").nullable(),
    /**
     * ACA-683 #8c: held while it carries a staff photo whose staff member has not acknowledged the
     * photo notice (a family-visible copy); signed for nobody until released, never deleted.
     */
    noticeHeldAt: ts().nullable(),
    /**
     * ACA-683 #8d d2: the staff official photo this copy carries (the original its copy chain
     * starts at), recorded per source photo id at copy time and by the notice sweep, so it
     * survives a deleted link. Copies are held while that photo is not cleared for families.
     */
    staffPhotoSourceId: publicIdRef("file").nullable(),
  },
});

export const ENTITIES = [FileRow];
export type FileEntity = InferEntity<typeof FileRow>;
