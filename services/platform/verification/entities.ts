// Academorix file contract:
// Purpose: entities, part of this unit.
// Boundary: what entities declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * verification's entities (backlog 17.4). The four case tables are tenant-owned (tenant filter +
 * RLS); the webhook ledger is global by design — see migrations/1_verification.up.sql.
 * Nothing here holds a document image, selfie, biometric or full provider payload.
 */

const ts = () => p.datetime().columnType("timestamptz");

export const VerificationCaseRow = defineEntity({
  name: "VerificationCaseRow",
  tableName: "verification_cases",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("verificationCase"),
    ...tenantColumns(),
    subjectKind: p.text(),
    subjectUserId: publicIdRef("user").nullable(),
    purpose: p.text(),
    country: p.text().nullable(),
    rootPath: p.text(),
    policyVersion: p.text(),
    status: p.text(),
    reason: p.text().nullable(),
    requestedBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
    verifiedAt: ts().nullable(),
    expiresAt: ts().nullable(),
    attemptAllowance: p.integer().default(3),
    escalatedAt: ts().nullable(),
  },
});

export const VerificationAttemptRow = defineEntity({
  name: "VerificationAttemptRow",
  tableName: "verification_attempts",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("verificationAttempt"),
    ...tenantColumns(),
    caseId: publicIdRef("verificationCase"),
    attemptNo: p.integer(),
    provider: p.text(),
    providerSessionId: p.text(),
    result: p.text().nullable(),
    reason: p.text().nullable(),
    createdAt: ts(),
    completedAt: ts().nullable(),
  },
});

export const VerificationEvidenceRow = defineEntity({
  name: "VerificationEvidenceRow",
  tableName: "verification_evidence",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("verificationEvidence"),
    ...tenantColumns(),
    caseId: publicIdRef("verificationCase"),
    provider: p.text(),
    providerRef: p.text(),
    evidenceType: p.text(),
    collectedAt: ts(),
    deleteAfter: ts(),
    deletedAt: ts().nullable(),
  },
});

export const VerificationConsentRow = defineEntity({
  name: "VerificationConsentRow",
  tableName: "verification_consents",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("verificationConsent"),
    ...tenantColumns(),
    caseId: publicIdRef("verificationCase"),
    subjectUserId: publicIdRef("user"),
    purpose: p.text(),
    noticeVersion: p.text(),
    locale: p.text(),
    recordedAt: ts(),
    withdrawnAt: ts().nullable(),
  },
});

/** Reviewer decisions and subject appeals (17.5): append-only (trigger in 2_review.up.sql). */
export const VerificationReviewRow = defineEntity({
  name: "VerificationReviewRow",
  tableName: "verification_reviews",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("verificationReview"),
    ...tenantColumns(),
    caseId: publicIdRef("verificationCase"),
    actorUserId: publicIdRef("user"),
    actorKind: p.text(),
    action: p.text(),
    reasonCode: p.text().nullable(),
    notes: p.text().nullable(),
    statusBefore: p.text(),
    statusAfter: p.text(),
    policyVersion: p.text(),
    decidedAt: ts(),
  },
});

/** A person linked to a business (KYB) case; required ones verify through `linkedCaseId`. */
export const VerificationPartyRow = defineEntity({
  name: "VerificationPartyRow",
  tableName: "verification_parties",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("verificationParty"),
    ...tenantColumns(),
    caseId: publicIdRef("verificationCase"),
    role: p.text(),
    subjectUserId: publicIdRef("user").nullable(),
    /** Opaque keyed hash of a provider-named person (registry / document sources); never a name. */
    personRef: p.text().nullable(),
    required: p.boolean(),
    linkedCaseId: publicIdRef("verificationCase").nullable(),
    source: p.text(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
  },
});

/** Provider event ledger: global, composite key (provider, event_key). */
export const WebhookEventRow = defineEntity({
  name: "WebhookEventRow",
  tableName: "verification_webhook_events",
  properties: {
    provider: p.text().primary(),
    eventKey: p.text().primary(),
    receivedAt: ts(),
  },
});

export type VerificationCaseEntity = InferEntity<typeof VerificationCaseRow>;
