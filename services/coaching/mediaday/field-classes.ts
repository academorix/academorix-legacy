import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of mediaday's entities (platform foundations F7: data and a
 * report; nothing reads it at run time). Keys: the `name` of the entity in `entities.ts`, then the
 * property name. The athlete and the files are a child's: the athlete id and every file id are
 * personal (the files are the child's reference photo and the generated portrait; no image bytes
 * ever sit in this database). Statuses, counts and times are internal.
 */
export const FIELD_CLASSES = defineFieldClasses({
  PortraitJobRow: {
    id: "internal",
    tenantId: "internal",
    athleteId: "personal",
    requestedBy: "internal",
    status: "internal",
    provider: "internal",
    method: "internal",
    referenceFileId: "personal",
    kitFileIds: "personal",
    resultFileId: "personal",
    providerRef: "personal",
    failureCode: "internal",
    attempts: "internal",
    credits: "internal",
    costMicros: "internal",
    retryAfter: "internal",
    createdAt: "internal",
    startedAt: "internal",
    finishedAt: "internal",
    updatedAt: "internal",
    version: "internal",
  },
  PortraitEventRow: {
    id: "internal",
    tenantId: "internal",
    jobId: "internal",
    fromStatus: "internal",
    toStatus: "internal",
    at: "internal",
    actorId: "internal",
  },
});
