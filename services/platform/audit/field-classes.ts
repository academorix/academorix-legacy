import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of audit's entities (platform foundations F7, wave 1: data and
 * a report; nothing reads it at run time). Read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name.
 * The sealed event holds before and after values of any audited field, so it is special (the audit
 * log masks it per field today). The chain hashes are integrity values, not credentials: internal.
 */
export const FIELD_CLASSES = defineFieldClasses({
  AuditEventRow: {
    id: "internal",
    tenantId: "internal",
    seq: "internal",
    dedupeKey: "internal",
    occurredAt: "internal",
    action: "internal",
    module: "internal",
    targetType: "internal",
    targetId: "internal",
    athleteId: "internal",
    actorUserId: "internal",
    actorKind: "internal",
    scopePath: "internal",
    event: "special",
    hash: "internal",
    prevHash: "internal",
  },
  AuditHead: {
    tenantId: "internal",
    seq: "internal",
    hash: "internal",
    verifiedAt: "internal",
    verifiedOk: "internal",
    verifiedCount: "internal",
    brokenSeq: "internal",
    brokenEventId: "internal",
    brokenReason: "internal",
    anchorSeq: "internal",
    anchorHash: "internal",
  },
});
