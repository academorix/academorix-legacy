/*
 * Verified badges (backlog 16.6 / 17.6, `GET /verification/badges`, services/platform/verification):
 * yes / no per member of the caller's academy — an identity check passed, or a UAE PASS SOP2/3
 * login. Display only: a badge never grants access, and never carries the Emirates ID number.
 * The academy's business check (KYB) gates the first Academorix Pay onboarding when the
 * `pay.requireBusinessVerification` flag is on (17.6); it never grants a role either.
 */

interface Idempotent {
  idempotencyKey: string;
}

/** Purposes an admin may request for someone else (verification `REQUESTABLE_PURPOSES`). */
export type RequestablePurpose = "staff_onboarding" | "guardian_step_up";

export type VerificationStatus =
  | "not_started"
  | "session_created"
  | "in_progress"
  | "submitted"
  | "needs_review"
  | "verified"
  | "rejected"
  | "expired"
  | "cancelled"
  | "provider_error";

export interface VerificationBadge {
  userId: string;
  verified: boolean;
  /** When a check passed (ISO); null for UAE PASS and for unverified members. */
  verifiedAt: string | null;
}

/** The case a request opened (or the open one it reused). No provider detail. */
export interface VerificationRequestResult {
  id: string;
  purpose: string;
  status: VerificationStatus;
  consented: boolean;
}

/** A case as its subject (or, for the business case, an owner / admin) sees it. */
export interface VerificationCaseSummary {
  id: string;
  purpose: string;
  status: VerificationStatus;
  /** A safe reason code, never provider detail. */
  reason: string | null;
  attemptsLeft: number;
  consented: boolean;
  verifiedAt: string | null;
}

/** Roles a person can hold in the business check (verification `PARTY_ROLES`). */
export const BUSINESS_PARTY_ROLES = [
  "director",
  "officer",
  "shareholder",
  "ubo",
  "authorized_representative",
] as const;
export type BusinessPartyRole = (typeof BUSINESS_PARTY_ROLES)[number];

/** A person the academy's business check needs (director, UBO, representative …). */
export interface BusinessVerificationParty {
  id: string;
  role: string;
  /** The academy member; null for a person the provider named that no member matched yet. */
  userId: string | null;
  /** declared (an owner / admin) | registry | document (the provider's KYB result). */
  source: "declared" | "registry" | "document";
  /** The KYB policy needs this person's own identity check. */
  required: boolean;
  /** Their own identity case (required people only). */
  caseId: string | null;
  status: VerificationStatus | null;
}

/** The academy's business check (KYB, 17.4 / 17.6); null case before anyone started one. */
export interface BusinessVerification {
  businessCase: VerificationCaseSummary | null;
  parties: BusinessVerificationParty[];
  /** Required roles no academy member holds yet: invite and link someone (or link a named person). */
  missingRoles: BusinessPartyRole[];
}

/* ---- Manual review console (row 17.5): platform operators with `verification_review` + MFA ---- */

/** Safe reason codes a case carries (verification `Reason`). */
export type VerificationReason =
  | "document_expired"
  | "unsupported_document"
  | "document_unreadable"
  | "face_match_failed"
  | "liveness_failed"
  | "possible_duplicate"
  | "data_mismatch"
  | "provider_unavailable"
  | "manual_review_required"
  | "abandoned"
  | "linked_persons_pending";

export type ReviewAction =
  | "approve"
  | "reject"
  | "request_resubmission"
  | "escalate"
  | "provider_issue";

export type ReviewReason =
  | "documents_consistent"
  | "appeal_upheld"
  | "appeal_denied"
  | "document_expired"
  | "document_unreadable"
  | "unsupported_document"
  | "data_mismatch"
  | "face_match_failed"
  | "liveness_failed"
  | "possible_duplicate"
  | "suspected_fraud"
  | "needs_senior_review"
  | "provider_unavailable";

/**
 * The reason codes each action accepts — mirrors `REVIEW_REASONS` in
 * services/platform/verification/domain.ts, which re-validates every decision (a drift answers
 * `invalid_argument`, never a wrong decision; review-domain.test.ts there fails on a drift).
 */
export const REVIEW_REASONS: Readonly<Record<ReviewAction, readonly ReviewReason[]>> = {
  approve: ["documents_consistent", "appeal_upheld"],
  reject: [
    "document_expired",
    "unsupported_document",
    "data_mismatch",
    "face_match_failed",
    "liveness_failed",
    "possible_duplicate",
    "suspected_fraud",
    "appeal_denied",
  ],
  request_resubmission: [
    "document_expired",
    "document_unreadable",
    "unsupported_document",
    "data_mismatch",
  ],
  escalate: ["needs_senior_review", "suspected_fraud", "possible_duplicate"],
  provider_issue: ["provider_unavailable"],
};

export const REVIEW_ACTIONS = Object.keys(REVIEW_REASONS) as readonly ReviewAction[];

/** Statuses a reviewer may decide (verification `REVIEWABLE`). */
export const REVIEWABLE_STATUSES: readonly VerificationStatus[] = ["submitted", "needs_review"];

/** One case awaiting review. Ids, statuses and codes only: never a name, document or image. */
export interface ReviewQueueItem {
  id: string;
  tenantId: string;
  purpose: string;
  country: string | null;
  status: VerificationStatus;
  reason: VerificationReason | null;
  policyVersion: string;
  attempts: number;
  escalated: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewQueueFilter {
  purpose?: string;
  /** ISO 3166-1 alpha-2. */
  country?: string;
  escalated?: boolean;
  cursor?: string;
  limit?: number;
}

export interface ReviewAttempt {
  attemptNo: number;
  provider: string;
  result: VerificationStatus | null;
  reason: VerificationReason | null;
  createdAt: string;
  completedAt: string | null;
}

export interface ReviewDecision {
  id: string;
  actorUserId: string;
  actorKind: "reviewer" | "subject";
  action: ReviewAction | "appeal";
  reasonCode: string | null;
  /** Reviewer-only context; never shown to the subject or written to the audit log. */
  notes: string | null;
  statusBefore: VerificationStatus;
  statusAfter: VerificationStatus;
  policyVersion: string;
  decidedAt: string;
}

export interface ReviewCase extends ReviewQueueItem {
  attemptAllowance: number;
  verifiedAt: string | null;
  attemptList: ReviewAttempt[];
  decisions: ReviewDecision[];
}

/** Provider sessions started in a month (17.7 cost view): counts only, no academy or person. */
export interface VerificationUsageRow {
  /** YYYY-MM (UTC). */
  month: string;
  provider: string;
  /** individual = KYC, organization = KYB. */
  kind: "individual" | "organization";
  sessions: number;
}

export interface VerificationApi {
  /** `GET /verification/mine` — the caller's own checks in the active academy, newest first. */
  myVerificationChecks(): Promise<{ items: VerificationCaseSummary[] }>;
  /** `GET /verification/business` — owner / admin only. */
  businessVerification(): Promise<BusinessVerification>;
  /** `POST /verification/business` — open (or reuse) the academy's business check. */
  openBusinessVerification(input: Idempotent): Promise<BusinessVerification>;
  /**
   * `POST /verification/business/parties` — owner / admin links a member (usr_…) to the open
   * business check in a role. Someone outside the academy is invited as a member first.
   */
  addBusinessVerificationParty(
    input: Idempotent & { subjectUserId: string; role: BusinessPartyRole },
  ): Promise<BusinessVerification>;
  /**
   * `POST /verification/business/parties/:partyId/link` — owner / admin links a person the
   * provider's registry / document result named (no member matched) to an academy member.
   */
  linkBusinessVerificationParty(
    input: Idempotent & { partyId: string; subjectUserId: string },
  ): Promise<BusinessVerification>;
  /**
   * Record the caller's consent to the notice they saw, then start a provider session for a
   * case they act for (their own, or the business case as owner / admin). Open `launchUrl`.
   */
  startVerificationCheck(
    input: Idempotent & {
      caseId: string;
      noticeVersion: string;
      locale: string;
      /**
       * Where the provider sends the person back: https (loopback http outside production).
       * Left out (mobile), the provider ends on its own "done" page and the app refetches.
       */
      returnUrl?: string;
    },
  ): Promise<{ launchUrl: string }>;
  /**
   * `POST /verification/cases/:id/appeal` — the person asks a reviewer to look again at a
   * rejection (once per case, within 30 days; the server refuses otherwise). No free text.
   */
  appealVerificationCase(input: Idempotent & { caseId: string }): Promise<VerificationCaseSummary>;
  /** `GET /verification/badges` — at most 100 user ids (usr_…). */
  verificationBadges(userIds: readonly string[]): Promise<{ items: VerificationBadge[] }>;
  /** `POST /verification/requests` — owner / admin only; the server checks the member's grants. */
  requestVerification(
    input: Idempotent & { subjectUserId: string; purpose: RequestablePurpose },
  ): Promise<VerificationRequestResult>;
  /** `GET /verification/review/queue` — reviewer only (else `not_found`); oldest first. */
  verificationReviewQueue(
    filter: ReviewQueueFilter,
  ): Promise<{ items: ReviewQueueItem[]; nextCursor: string | null }>;
  /** `GET /verification/review/usage` — reviewer only; the last 6 months, newest first. */
  verificationUsage(): Promise<{ items: VerificationUsageRow[] }>;
  /** `GET /verification/review/cases/:id` — reviewer only; every read is audited. */
  verificationReviewCase(id: string): Promise<ReviewCase>;
  /** `POST /verification/review/cases/:id/decision` — reviewer only; audited, append-only. */
  decideVerificationCase(
    input: Idempotent & {
      id: string;
      action: ReviewAction;
      reasonCode: ReviewReason;
      notes?: string;
    },
  ): Promise<ReviewCase>;
}
