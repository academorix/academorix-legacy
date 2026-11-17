import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of verification's entities (platform foundations F7, wave 1: data and
 * a report; nothing reads it at run time). Read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name.
 * Identity verification rows hold ids, states and codes, never a name, date of birth or document
 * number (AGENTS.md). Reviewer notes are free text about a person's identity check and may record
 * a suspicion or a document detail: special. The party person reference is a keyed hash of a
 * person: personal.
 */
export const FIELD_CLASSES = defineFieldClasses({
  VerificationCaseRow: {
    id: "internal",
    tenantId: "internal",
    subjectKind: "internal",
    subjectUserId: "internal",
    purpose: "internal",
    country: "internal",
    rootPath: "internal",
    policyVersion: "internal",
    status: "internal",
    reason: "internal",
    requestedBy: "internal",
    createdAt: "internal",
    updatedAt: "internal",
    verifiedAt: "internal",
    expiresAt: "internal",
    attemptAllowance: "internal",
    escalatedAt: "internal",
  },
  VerificationAttemptRow: {
    id: "internal",
    tenantId: "internal",
    caseId: "internal",
    attemptNo: "internal",
    provider: "internal",
    providerSessionId: "internal",
    result: "internal",
    reason: "internal",
    createdAt: "internal",
    completedAt: "internal",
  },
  VerificationEvidenceRow: {
    id: "internal",
    tenantId: "internal",
    caseId: "internal",
    provider: "internal",
    providerRef: "internal",
    evidenceType: "internal",
    collectedAt: "internal",
    deleteAfter: "internal",
    deletedAt: "internal",
  },
  VerificationConsentRow: {
    id: "internal",
    tenantId: "internal",
    caseId: "internal",
    subjectUserId: "internal",
    purpose: "internal",
    noticeVersion: "internal",
    locale: "internal",
    recordedAt: "internal",
    withdrawnAt: "internal",
  },
  VerificationReviewRow: {
    id: "internal",
    tenantId: "internal",
    caseId: "internal",
    actorUserId: "internal",
    actorKind: "internal",
    action: "internal",
    reasonCode: "internal",
    notes: "special",
    statusBefore: "internal",
    statusAfter: "internal",
    policyVersion: "internal",
    decidedAt: "internal",
  },
  VerificationPartyRow: {
    id: "internal",
    tenantId: "internal",
    caseId: "internal",
    role: "internal",
    subjectUserId: "internal",
    personRef: "personal",
    required: "internal",
    linkedCaseId: "internal",
    source: "internal",
    createdBy: "internal",
    createdAt: "internal",
  },
  WebhookEventRow: {
    provider: "internal",
    eventKey: "internal",
    receivedAt: "internal",
  },
});
