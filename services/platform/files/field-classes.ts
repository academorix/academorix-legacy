import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of files's entities (platform foundations F7, wave 1: data and
 * a report; nothing reads it at run time). Read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name.
 * The file name is personal (AGENTS.md); the bytes live in the bucket and are never a column. The
 * object key and the content hash locate a file but grant nothing without a signed URL, so
 * internal.
 */
export const FIELD_CLASSES = defineFieldClasses({
  FileRow: {
    id: "internal",
    tenantId: "internal",
    purpose: "internal",
    ownerId: "internal",
    name: "personal",
    mime: "internal",
    sizeBytes: "internal",
    sha256: "internal",
    durationSeconds: "internal",
    objectKey: "internal",
    status: "internal",
    uploadedBy: "internal",
    requestKey: "internal",
    readers: "internal",
    variants: "internal",
    createdAt: "internal",
    uploadedAt: "internal",
    scannedAt: "internal",
  },
});
