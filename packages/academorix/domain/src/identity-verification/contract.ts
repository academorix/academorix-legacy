/**
 * Identity verification (KYC + KYB) contract, ADR 0012. Pure types and rules: no I/O, no clock read.
 *
 * Access (enforced by `services/platform/verification`, stated here so the rule travels with the type):
 * the subject and platform reviewers see a case; a tenant admin and a domain service see only the
 * `VerificationSummary` (safe reasons). No document number, image, selfie or biometric ever appears in
 * a type of this module.
 */

/** Overall case status. Provider status names never leak past the adapter. */
export const VERIFICATION_STATUSES = [
  "not_required",
  "not_started",
  "session_created",
  "in_progress",
  "submitted",
  "pending_provider",
  "awaiting_user",
  "needs_review",
  "verified",
  "rejected",
  "expired",
  "cancelled",
  "provider_error",
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

/** A case in one of these changes again only through a new attempt, an appeal or re-verification. */
export const TERMINAL_STATUSES: readonly VerificationStatus[] = [
  "verified",
  "rejected",
  "expired",
  "cancelled",
];

export function isTerminalStatus(status: VerificationStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

/**
 * The transition table. `cancelled` is reachable from every open state (consent withdrawn, subject
 * left the academy); `awaiting_user` also covers a KYB parent waiting for its linked people.
 */
const NEXT: Record<VerificationStatus, readonly VerificationStatus[]> = {
  not_required: ["not_started"],
  not_started: ["session_created", "cancelled", "not_required"],
  session_created: ["in_progress", "awaiting_user", "expired", "cancelled", "provider_error"],
  in_progress: ["submitted", "awaiting_user", "expired", "cancelled", "provider_error"],
  awaiting_user: [
    "in_progress",
    "submitted",
    "pending_provider",
    "needs_review",
    "expired",
    "cancelled",
  ],
  submitted: [
    "pending_provider",
    "awaiting_user",
    "needs_review",
    "verified",
    "rejected",
    "cancelled",
    "provider_error",
  ],
  pending_provider: [
    "awaiting_user",
    "needs_review",
    "verified",
    "rejected",
    "expired",
    "cancelled",
    "provider_error",
  ],
  needs_review: ["verified", "rejected", "awaiting_user", "cancelled", "provider_error"],
  provider_error: ["session_created", "pending_provider", "needs_review", "cancelled"],
  // Re-verification and appeal open a new attempt or a review, never a silent edit.
  verified: ["expired", "needs_review"],
  rejected: ["needs_review", "session_created"],
  expired: ["session_created"],
  cancelled: ["session_created"],
};

export function canTransitionVerification(
  from: VerificationStatus,
  to: VerificationStatus,
): boolean {
  return NEXT[from].includes(to);
}

/** Statuses an adapter may report. `not_required` / `not_started` / `session_created` are ours. */
export const PROVIDER_OUTCOME_STATUSES = [
  "in_progress",
  "awaiting_user",
  "submitted",
  "pending_provider",
  "needs_review",
  "verified",
  "rejected",
  "expired",
  "cancelled",
  "provider_error",
] as const satisfies readonly VerificationStatus[];
export type ProviderOutcomeStatus = (typeof PROVIDER_OUTCOME_STATUSES)[number];

/** Why a status is what it is. Separate from the status; only safe ones reach a client. */
export const REASON_CODES = [
  "document_expired",
  "unsupported_document",
  "document_unreadable",
  "face_match_failed",
  "liveness_failed",
  "possible_duplicate",
  "data_mismatch",
  "provider_unavailable",
  "manual_review_required",
  "attempts_exhausted",
  "consent_withdrawn",
  // KYB: structured check values, not substitutes for the case status.
  "registry_match",
  "registry_mismatch",
  "company_inactive",
  "entity_type_mismatch",
  "ownership_data_incomplete",
  "supporting_document_required",
  "representative_pending",
  "linked_persons_pending",
  "authority_not_proven",
  // Screening (only when a policy turns AML on): reviewers adjudicate, never auto-reject.
  "screening_possible_match",
] as const;
export type ReasonCode = (typeof REASON_CODES)[number];

/** Anti-fraud and screening signals: reviewers see them; the subject and tenant admins never do. */
export const RESTRICTED_REASON_CODES: readonly ReasonCode[] = [
  "possible_duplicate",
  "data_mismatch",
  "screening_possible_match",
];

export function isRestrictedReason(reason: ReasonCode): boolean {
  return RESTRICTED_REASON_CODES.includes(reason);
}

export function safeReasons(reasons: readonly ReasonCode[]): ReasonCode[] {
  return reasons.filter((r) => !isRestrictedReason(r));
}

export const SUBJECT_KINDS = ["person", "business"] as const;
export type SubjectKind = (typeof SUBJECT_KINDS)[number];

/**
 * Who is verified. A person is a user (`usr_…`, an adult: minors are never subjects); a business is a
 * legal entity (`ent_…`, account-owned, shared by the organization's academies, ADR 0011). Both ids come
 * from the server's own records, never from a request body.
 */
export type VerificationSubject =
  | { kind: "person"; userId: string }
  | { kind: "business"; entityId: string };

/** Why a check is asked for; policies are keyed by it. */
export const VERIFICATION_PURPOSES = [
  "staff_onboarding",
  "guardian_step_up",
  "tenant_admin",
  "business_payouts",
  /** A director / UBO / representative a KYB case needs verified; always linked to a parent case. */
  "business_party",
] as const;
export type VerificationPurpose = (typeof VERIFICATION_PURPOSES)[number];

export const PURPOSE_SUBJECT: Record<VerificationPurpose, SubjectKind> = {
  staff_onboarding: "person",
  guardian_step_up: "person",
  tenant_admin: "person",
  business_payouts: "business",
  business_party: "person",
};

/** The only verification facts a domain service or client may read. No document data, ever. */
export interface VerificationSummary {
  caseId: string;
  subjectKind: SubjectKind;
  purpose: VerificationPurpose;
  status: VerificationStatus;
  /** Safe reasons only. */
  reasons: ReasonCode[];
  policyVersion: number;
  verifiedAt: string | null;
  expiresAt: string | null;
}

/** Builds the summary from a case, dropping restricted reasons. The one way a summary is made. */
export function toVerificationSummary(input: {
  caseId: string;
  subjectKind: SubjectKind;
  purpose: VerificationPurpose;
  status: VerificationStatus;
  reasons: readonly ReasonCode[];
  policyVersion: number;
  verifiedAt: string | null;
  expiresAt: string | null;
}): VerificationSummary {
  return {
    caseId: input.caseId,
    subjectKind: input.subjectKind,
    purpose: input.purpose,
    status: input.status,
    reasons: safeReasons(input.reasons),
    policyVersion: input.policyVersion,
    verifiedAt: input.verifiedAt,
    expiresAt: input.expiresAt,
  };
}

/**
 * Versioned events (`encore.dev/pubsub`, one topic `verification-events`, discriminated by `name`).
 * The plan's `guardian.*` and `organization.*` names are folded into `verification.*`: the subject kind
 * and `parentCaseId` say which they are.
 */
export const VERIFICATION_EVENTS = [
  "verification.case-created",
  "verification.session-created",
  "verification.submitted",
  "verification.pending-review",
  "verification.verified",
  "verification.rejected",
  "verification.expired",
  "verification.cancelled",
  "verification.resubmission-requested",
  "verification.evidence-deletion-requested",
  "verification.provider-error",
  "verification.consent-recorded",
  "verification.consent-withdrawn",
  "verification.party-required",
  "verification.party-updated",
  "verification.reverification-required",
] as const;
export type VerificationEventName = (typeof VERIFICATION_EVENTS)[number];

/** The event a status change publishes; null when the change is not announced (internal steps). */
export const STATUS_EVENT: Record<VerificationStatus, VerificationEventName | null> = {
  not_required: null,
  not_started: "verification.case-created",
  session_created: "verification.session-created",
  in_progress: null,
  submitted: "verification.submitted",
  pending_provider: null,
  // Cause-dependent: `resubmission-requested` (the subject must act) or `party-required` (a KYB parent
  // waits for its linked people); the service picks one.
  awaiting_user: null,
  needs_review: "verification.pending-review",
  verified: "verification.verified",
  rejected: "verification.rejected",
  expired: "verification.expired",
  cancelled: "verification.cancelled",
  provider_error: "verification.provider-error",
};

/** Ids, status, safe reasons, tenant, policy version, correlation id. No document data, no names. */
export interface VerificationEvent {
  name: VerificationEventName;
  version: 1;
  tenantId: string;
  caseId: string;
  subject: VerificationSubject;
  purpose: VerificationPurpose;
  status: VerificationStatus;
  /** Safe reasons only (built with `safeReasons`). */
  reasons: ReasonCode[];
  policyVersion: number;
  /** Set on a `business_party` case: the KYB case it belongs to. */
  parentCaseId: string | null;
  correlationId: string;
  occurredAt: string;
}

/** Business party roles for KYB; a verified business never grants an admin right. */
export const PARTY_ROLES = [
  "director",
  "officer",
  "shareholder",
  "ubo",
  "authorized_representative",
] as const;
export type PartyRole = (typeof PARTY_ROLES)[number];

/** Where a KYB fact came from. Reviewers weigh them differently; a declaration never auto-approves. */
export const FACT_SOURCES = ["registry", "document", "declared"] as const;
export type FactSource = (typeof FACT_SOURCES)[number];

/** One linked party's state, as the KYB parent sees it. */
export interface BusinessPartyState {
  role: PartyRole;
  /** False when policy does not ask this party for individual KYC. */
  required: boolean;
  /** The linked `business_party` case status; null before the case exists. */
  status: VerificationStatus | null;
}

/**
 * Aggregates a KYB parent (plan §4.2.1 step 8): the parent is final only when every required party is
 * in an acceptable terminal state. A party still working keeps the parent `awaiting_user` (not a
 * failure); a rejected or expired required party sends the parent to review, never to auto-reject.
 */
export function aggregateBusinessStatus(
  entityStatus: VerificationStatus,
  parties: readonly BusinessPartyState[],
): { status: VerificationStatus; reasons: ReasonCode[] } {
  if (entityStatus !== "verified") return { status: entityStatus, reasons: [] };
  const required = parties.filter((p) => p.required);
  if (
    required.some(
      (p) => p.status === "rejected" || p.status === "expired" || p.status === "cancelled",
    )
  )
    return { status: "needs_review", reasons: ["manual_review_required"] };
  if (required.some((p) => p.status === "needs_review"))
    return { status: "needs_review", reasons: ["linked_persons_pending"] };
  const pending = required.filter((p) => p.status !== "verified");
  if (pending.length === 0) return { status: "verified", reasons: [] };
  const reasons: ReasonCode[] = ["linked_persons_pending"];
  if (pending.some((p) => p.role === "authorized_representative"))
    reasons.push("representative_pending");
  return { status: "awaiting_user", reasons };
}

/** What a platform reviewer may do (17.5). Every action needs a reason code and is audited. */
export const REVIEW_ACTIONS = [
  "approve",
  "reject",
  "request_resubmission",
  "escalate",
  "mark_provider_issue",
] as const;
export type ReviewAction = (typeof REVIEW_ACTIONS)[number];

/** The status a review action moves a `needs_review` case to; `escalate` keeps it in review. */
export const REVIEW_ACTION_STATUS: Record<ReviewAction, VerificationStatus> = {
  approve: "verified",
  reject: "rejected",
  request_resubmission: "awaiting_user",
  escalate: "needs_review",
  mark_provider_issue: "provider_error",
};

export interface ReviewDecision {
  caseId: string;
  reviewerUserId: string;
  action: ReviewAction;
  reason: ReasonCode;
  /** Free text, reviewers only; never in an event, summary or notification. */
  note: string | null;
  policyVersion: number;
  decidedAt: string;
}

/**
 * Consent (or other legal basis) for a check, append-only. For a guardian step-up the guardian is the
 * subject and consents for themself; a child is never a subject.
 */
export const VERIFICATION_LEGAL_BASES = [
  "consent",
  "contract",
  "legal_obligation",
  "legitimate_interest",
] as const;
export type VerificationLegalBasis = (typeof VERIFICATION_LEGAL_BASES)[number];

export interface VerificationConsentRecord {
  caseId: string;
  /** The person who agreed (the subject, or the business's representative for KYB). */
  actorUserId: string;
  purpose: VerificationPurpose;
  legalBasis: VerificationLegalBasis;
  /** The notice text version the person saw; set by the policy. */
  noticeVersion: string;
  language: "en" | "ar" | "ru";
  action: "granted" | "withdrawn";
  recordedAt: string;
}

/** Retention is set per data class, never one global number (counsel signs each off). */
export const VERIFICATION_RETENTION_CLASSES = [
  "vendor_evidence",
  "case_metadata",
  "consent",
  "review",
  "webhook_event",
] as const;
export type VerificationRetentionClass = (typeof VERIFICATION_RETENTION_CLASSES)[number];

/** A pointer to evidence held by the vendor; the evidence itself is never copied to us. */
export interface EvidenceReference {
  caseId: string;
  providerKey: string;
  evidenceRef: string;
  kind: "document" | "selfie" | "liveness" | "business_document" | "registry_extract";
  collectedAt: string;
  deleteBy: string;
  deletion: "scheduled" | "requested" | "deleted" | "failed";
}
