import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of attendance's entities (platform foundations F7, wave 1: data
 * and a report; nothing reads it at run time). Read by `packages/academorix/cli/src/core/scripts/gen/field-classes.script.mjs` into
 * `apps/academorix/help/src/internal/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name. A coach's note on a mark is about a child, so it is personal; the credential's
 * UID hash and the idempotency key are secret; the stored idempotency response can hold
 * anything a write returned, so it is personal.
 */
export const FIELD_CLASSES = defineFieldClasses({
  RegisterRow: {
    eventId: "internal",
    tenantId: "internal",
    scopeId: "internal",
    scopePath: "internal",
    teamId: "internal",
    state: "internal",
    submittedBy: "internal",
    submittedAt: "internal",
    confirmedBy: "internal",
    confirmedAt: "internal",
    rejectedBy: "internal",
    rejectedAt: "internal",
    rejectReason: "internal",
    version: "internal",
    createdAt: "internal",
    updatedAt: "internal",
  },
  MarkRow: {
    eventId: "internal",
    athleteId: "internal",
    tenantId: "internal",
    scopeId: "internal",
    scopePath: "internal",
    status: "internal",
    method: "internal",
    note: "personal",
    minutesLate: "internal",
    revision: "internal",
    recordedStatus: "internal",
    observedAt: "internal",
    updatedBy: "internal",
    updatedAt: "internal",
  },
  IdempotencyRow: {
    op: "internal",
    key: "secret",
    tenantId: "internal",
    response: "personal",
    createdAt: "internal",
  },
  AccessCredentialRow: {
    id: "internal",
    tenantId: "internal",
    scopeId: "internal",
    scopePath: "internal",
    uidHash: "secret",
    uidLast4: "internal",
    kind: "internal",
    holderKind: "internal",
    holderId: "internal",
    status: "internal",
    replacedBy: "internal",
    issuedBy: "internal",
    createdAt: "internal",
    updatedAt: "internal",
  },
  GateRow: {
    id: "internal",
    tenantId: "internal",
    scopeId: "internal",
    scopePath: "internal",
    label: "internal",
    status: "internal",
    createdAt: "internal",
  },
  CheckinLogRow: {
    id: "internal",
    tenantId: "internal",
    scopeId: "internal",
    scopePath: "internal",
    gateId: "internal",
    credentialId: "internal",
    holderKind: "internal",
    holderId: "internal",
    outcome: "internal",
    eventId: "internal",
    method: "internal",
    at: "internal",
  },
});
