import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

import type { CaseFacts } from "./domain";

/*
 * verification's entities (backlog 17.4). Cases, attempts, evidence references, consents and
 * key people are tenant-owned (tenant filter + RLS ENABLE + FORCE). The webhook ledger is global
 * by design; the session routes, known tenants and the outbox are raw SQL (outbox.ts, store.ts) —
 * see migrations/. Nothing here holds a document image, selfie, biometric, name, date of birth,
 * document / registration number or full provider payload.
 */

const ts = () => p.datetime().columnType("timestamptz");
const textArray = () => p.array().columnType("text[]").defaultRaw("'{}'");

export const VerificationCaseRow = defineEntity({
  name: "VerificationCaseRow",
  tableName: "verification_cases",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("verificationCase"),
    ...tenantColumns(),
    /** individual (KYC) | organization (KYB of the academy's legal entity) */
    subjectKind: p.text(),
    /** The person verified; null for a business case and for a KYB key person (not our user). */
    subjectUserId: publicIdRef("user").nullable(),
    purpose: p.text(),
    country: p.text().nullable(),
    rootPath: p.text(),
    policyVersion: p.text(),
    policyHash: p.text().nullable(),
    status: p.text(),
    /** Reason codes; restricted ones are filtered out of every non-reviewer surface. */
    reasons: textArray(),
    facts: p.json<CaseFacts>().defaultRaw("'{}'"),
    parentCaseId: publicIdRef("verificationCase").nullable(),
    requestedBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
    verifiedAt: ts().nullable(),
    expiresAt: ts().nullable(),
    closedAt: ts().nullable(),
    deletionRequestedAt: ts().nullable(),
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
    /** individual | business — which provider capability the session belongs to. */
    kind: p.text().defaultRaw("'individual'"),
    provider: p.text(),
    providerSessionId: p.text(),
    /** The provider's latest normalized status for this session. */
    result: p.text().nullable(),
    reasons: textArray(),
    createdAt: ts(),
    completedAt: ts().nullable(),
    lastEventAt: ts().nullable(),
    lastPolledAt: ts().nullable(),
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
    /** The provider session holding the evidence (the pointer we delete by). */
    providerRef: p.text(),
    /** identity_session | business_session */
    evidenceType: p.text(),
    collectedAt: ts(),
    deleteAfter: ts(),
    deletedAt: ts().nullable(),
    privacyErasure: p.boolean().default(false),
    deleteAttempts: p.integer().default(0),
    lastError: p.text().nullable(),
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

export const VerificationPartyRow = defineEntity({
  name: "VerificationPartyRow",
  tableName: "verification_parties",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("verificationParty"),
    ...tenantColumns(),
    caseId: publicIdRef("verificationCase"),
    provider: p.text(),
    providerPartyId: p.text(),
    entityType: p.text(),
    roles: textArray(),
    ownershipBp: p.integer().nullable(),
    source: p.text(),
    requiresVerification: p.boolean().default(false),
    skipped: p.boolean().default(false),
    childCaseId: publicIdRef("verificationCase").nullable(),
    status: p.text().nullable(),
    updatedAt: ts(),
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
    outcome: p.text().nullable(),
  },
});

export const ENTITIES = [
  VerificationCaseRow,
  VerificationAttemptRow,
  VerificationEvidenceRow,
  VerificationConsentRow,
  VerificationPartyRow,
  WebhookEventRow,
];

export type VerificationCaseEntity = InferEntity<typeof VerificationCaseRow>;
export type VerificationAttemptEntity = InferEntity<typeof VerificationAttemptRow>;
export type VerificationPartyEntity = InferEntity<typeof VerificationPartyRow>;
