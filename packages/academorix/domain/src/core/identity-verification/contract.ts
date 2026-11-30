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

const NEXT: Record<VerificationStatus, readonly VerificationStatus[]> = {
  not_required: ["not_started"],
  not_started: ["session_created", "cancelled", "not_required"],
  session_created: ["in_progress", "awaiting_user", "expired", "cancelled", "provider_error"],
  in_progress: ["submitted", "awaiting_user", "expired", "cancelled", "provider_error"],
  awaiting_user: ["in_progress", "submitted", "expired", "cancelled"],
  submitted: ["pending_provider", "needs_review", "verified", "rejected", "provider_error"],
  pending_provider: ["needs_review", "verified", "rejected", "expired", "provider_error"],
  needs_review: ["verified", "rejected", "awaiting_user"],
  provider_error: ["session_created", "pending_provider", "cancelled"],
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
  // KYB: structured check values, not substitutes for the case status.
  "registry_match",
  "registry_mismatch",
  "ownership_data_incomplete",
  "representative_pending",
  "linked_persons_pending",
  "authority_not_proven",
] as const;
export type ReasonCode = (typeof REASON_CODES)[number];

/** Anti-fraud signals: reviewers see them; the subject and tenant admins never do. */
export const RESTRICTED_REASON_CODES: readonly ReasonCode[] = [
  "possible_duplicate",
  "data_mismatch",
];

export function safeReasons(reasons: readonly ReasonCode[]): ReasonCode[] {
  return reasons.filter((r) => !RESTRICTED_REASON_CODES.includes(r));
}

export const SUBJECT_KINDS = ["person", "business"] as const;
export type SubjectKind = (typeof SUBJECT_KINDS)[number];

/** Why a check is asked for; policies are keyed by it. */
export const VERIFICATION_PURPOSES = [
  "staff_onboarding",
  "guardian_step_up",
  "tenant_admin",
  "business_payouts",
] as const;
export type VerificationPurpose = (typeof VERIFICATION_PURPOSES)[number];

export const PURPOSE_SUBJECT: Record<VerificationPurpose, SubjectKind> = {
  staff_onboarding: "person",
  guardian_step_up: "person",
  tenant_admin: "person",
  business_payouts: "business",
};

/** The only verification facts a domain service or client may read. No document data, ever. */
export interface VerificationSummary {
  caseId: string;
  purpose: VerificationPurpose;
  status: VerificationStatus;
  /** Safe reasons only. */
  reasons: ReasonCode[];
  policyVersion: number;
  verifiedAt: string | null;
  expiresAt: string | null;
}

/** Versioned events (`encore.dev/pubsub`): ids, status, safe reasons, tenant, policy version, correlation id. */
export const VERIFICATION_EVENTS = [
  "verification.case-created",
  "verification.session-created",
  "verification.submitted",
  "verification.pending-review",
  "verification.verified",
  "verification.rejected",
  "verification.expired",
  "verification.resubmission-requested",
  "verification.evidence-deletion-requested",
  "verification.provider-error",
  "verification.consent-recorded",
  "verification.party-required",
  "verification.party-updated",
  "verification.reverification-required",
] as const;
export type VerificationEventName = (typeof VERIFICATION_EVENTS)[number];

export interface VerificationEvent {
  name: VerificationEventName;
  version: 1;
  tenantId: string;
  caseId: string;
  purpose: VerificationPurpose;
  status: VerificationStatus;
  reasons: ReasonCode[];
  policyVersion: number;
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
