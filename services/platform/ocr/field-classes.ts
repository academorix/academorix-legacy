import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of ocr's entities (platform foundations F7, wave 1: data and
 * a report; nothing reads it at run time). Read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name.
 * The extracted values are identity and document fields (name, date of birth, document number,
 * nationality): special, as the audit log already treats document numbers. The job row holds ids
 * and codes only.
 */
export const FIELD_CLASSES = defineFieldClasses({
  OcrJobRow: {
    id: "internal",
    tenantId: "internal",
    kind: "internal",
    fileId: "internal",
    submittedBy: "internal",
    rootPath: "internal",
    status: "internal",
    failureReason: "internal",
    provider: "internal",
    createdAt: "internal",
    updatedAt: "internal",
    reviewDueAt: "internal",
    finishedAt: "internal",
  },
  OcrFieldRow: {
    jobId: "internal",
    key: "internal",
    tenantId: "internal",
    value: "special",
    confidence: "internal",
    source: "internal",
    issue: "internal",
  },
});
