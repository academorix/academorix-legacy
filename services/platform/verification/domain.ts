/*
 * Provider-neutral verification domain (backlog 17.3/17.4): Academorix-owned statuses and reason
 * codes, the versioned policy engine and the provider capability interfaces. Provider status
 * names never leave an adapter.
 */

// Literal union: the Encore parser rejects `(typeof X)[number]` in API types.
export type CaseStatus =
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
export const CASE_STATUSES: readonly CaseStatus[] = [
  "not_started",
  "session_created",
  "in_progress",
  "submitted",
  "needs_review",
  "verified",
  "rejected",
  "expired",
  "cancelled",
  "provider_error",
];

/** Safe, user-showable reasons. Anti-fraud detail is never carried (restricted, reviewer-only). */
// Literal union: the Encore parser rejects `(typeof X)[number]` in API types.
export type Reason =
  | "document_expired"
  | "unsupported_document"
  | "document_unreadable"
  | "face_match_failed"
  | "liveness_failed"
  | "possible_duplicate"
  | "data_mismatch"
  | "provider_unavailable"
  | "manual_review_required"
  | "abandoned";
export const REASONS: readonly Reason[] = [
  "document_expired",
  "unsupported_document",
  "document_unreadable",
  "face_match_failed",
  "liveness_failed",
  "possible_duplicate",
  "data_mismatch",
  "provider_unavailable",
  "manual_review_required",
  "abandoned",
];

// Literal union: the Encore parser rejects `(typeof X)[number]` in API types.
export type Purpose = "staff_onboarding" | "guardian_step_up" | "tenant_admin";
export const PURPOSES: readonly Purpose[] = [
  "staff_onboarding",
  "guardian_step_up",
  "tenant_admin",
];

export const isPurpose = (v: unknown): v is Purpose => PURPOSES.includes(v as Purpose);

const TERMINAL: readonly CaseStatus[] = ["verified", "rejected", "expired", "cancelled"];
const RANK: Record<CaseStatus, number> = {
  not_started: 0,
  session_created: 1,
  in_progress: 2,
  submitted: 3,
  needs_review: 4,
  verified: 5,
  rejected: 5,
  expired: 5,
  cancelled: 5,
  provider_error: -1,
};

/**
 * Webhooks arrive out of order and are retried: a terminal case never changes, and a case
 * never moves backwards (`provider_error` is a note on the attempt, not a case transition).
 */
export function canTransition(from: CaseStatus, to: CaseStatus): boolean {
  if (TERMINAL.includes(from) || to === "provider_error") return false;
  return RANK[to] >= RANK[from] && to !== from;
}

export const isTerminal = (s: CaseStatus): boolean => TERMINAL.includes(s);

/** Attempts allowed per case before a reviewer must open a resubmission (retry limit). */
export const MAX_ATTEMPTS = 3;

/** Bump when the rules below change; stored on every case. */
export const POLICY_VERSION = "2026-10-v1";

export interface PolicyInput {
  purpose: Purpose;
  /** Role keys the subject holds (or will hold) in the academy. */
  roles: readonly string[];
  /** Under 18: never asked for a document or selfie directly (guardian-led flow only). */
  subjectIsMinor: boolean;
  country: string | null;
}

export type PolicyDecision =
  | { allowed: true; version: string }
  | { allowed: false; version: string; code: "minor_subject" | "not_required" | "country" };

/**
 * Launch countries and per-role requirements are open decisions (17.1, drafted in
 * docs/plans/kyc-phase-0-decisions.md): `null` = any country.
 * shortcut: staff/admin roles are matched by key, not by a configurable per-tenant rule;
 * move to tenant settings when 17.6 needs per-academy requirements.
 */
export const LAUNCH_COUNTRIES: readonly string[] | null = null;

const STAFF_ROLES = ["coach", "staff", "medical", "dsl"];
const ADMIN_ROLES = ["owner", "admin"];

export function evaluatePolicy(i: PolicyInput): PolicyDecision {
  const v = POLICY_VERSION;
  if (i.subjectIsMinor) return { allowed: false, version: v, code: "minor_subject" };
  if (LAUNCH_COUNTRIES && i.country && !LAUNCH_COUNTRIES.includes(i.country))
    return { allowed: false, version: v, code: "country" };
  const needed =
    i.purpose === "guardian_step_up" || // asked for explicitly by a policy-driven step-up
    (i.purpose === "staff_onboarding" && i.roles.some((r) => STAFF_ROLES.includes(r))) ||
    (i.purpose === "tenant_admin" && i.roles.some((r) => ADMIN_ROLES.includes(r)));
  return needed
    ? { allowed: true, version: v }
    : { allowed: false, version: v, code: "not_required" };
}

/* ---- Product workflows (17.6) ---- */

/** Purposes an owner / admin may ask another member to complete (the member still consents). */
export const REQUESTABLE_PURPOSES: readonly Purpose[] = ["staff_onboarding", "guardian_step_up"];

export interface BadgeCase {
  status: string;
  verifiedAt?: Date | null;
  expiresAt?: Date | null;
}

/**
 * The "verified" badge for a member: the latest unexpired verified case. Display only — a badge
 * (or a verified business) never grants a role or permission; access comes from iam grants alone.
 */
export function badgeOf(cases: readonly BadgeCase[], now = new Date()): Date | null {
  let best: Date | null = null;
  for (const c of cases)
    if (c.status === "verified" && c.verifiedAt && !(c.expiresAt && c.expiresAt <= now))
      if (!best || c.verifiedAt > best) best = c.verifiedAt;
  return best;
}

/* ---- Provider interface (capabilities are explicit: KYC and KYB are not interchangeable) ---- */

export interface CreateIndividualSessionInput {
  /** Echoed back by the provider on every webhook; carries our ids only, never personal data. */
  correlation: string;
  locale: string;
  /** Where the provider sends the person afterwards. */
  returnUrl: string | null;
}

export interface ProviderSession {
  sessionId: string;
  /** Short-lived launch URL the client opens. */
  launchUrl: string;
}

export interface VerifiedProviderEvent {
  /** Idempotency key of this delivery (stable across the provider's retries). */
  eventKey: string;
  sessionId: string;
  correlation: string | null;
  status: CaseStatus;
  reason: Reason | null;
  occurredAt: Date;
}

export interface IndividualVerificationProvider {
  readonly key: string;
  createSession(input: CreateIndividualSessionInput): Promise<ProviderSession>;
  /** Verifies the signature over the exact raw body and replay window; null = not authentic. */
  verifyWebhook(
    headers: Record<string, string>,
    rawBody: string,
    now?: Date,
  ): VerifiedProviderEvent | null;
  /**
   * Deletes the provider-held evidence of one session (retention). `not_found` counts as done:
   * the provider no longer holds it. Throws on any other failure so the sweep retries.
   */
  deleteEvidence(providerRef: string): Promise<"deleted" | "not_found">;
}

/* ---- Manual review (backlog 17.5) ---- */

// Literal union: the Encore parser rejects `(typeof X)[number]` in API types.
export type ReviewAction =
  | "approve"
  | "reject"
  | "request_resubmission"
  | "escalate"
  | "provider_issue";

/** Reviewer reason codes. Some are restricted (anti-fraud) and never reach the subject. */
// Literal union: the Encore parser rejects `(typeof X)[number]` in API types.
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

/** The reason codes each action accepts: a decision always carries one. */
export const REVIEW_REASONS: Record<ReviewAction, readonly ReviewReason[]> = {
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

export const isReviewAction = (v: unknown): v is ReviewAction =>
  typeof v === "string" && Object.hasOwn(REVIEW_REASONS, v);

/** Statuses a reviewer may decide: the provider handed over, or the subject appealed. */
export const REVIEWABLE: readonly CaseStatus[] = ["submitted", "needs_review"];

export interface ReviewOutcome {
  status: CaseStatus;
  /** The safe reason the subject sees; restricted codes (suspected_fraud …) become null. */
  reason: Reason | null;
  /** Resubmission / provider issue: one more attempt, not counted against the person. */
  extraAttempt: boolean;
  escalated: boolean;
}

/**
 * What a reviewer decision does to a case, or null when it is not allowed (a case not awaiting
 * review, or a reason code the action does not accept). Reviewer decisions are explicit human
 * acts, so a resubmission may move a case back to `not_started` — provider webhooks never can.
 */
export function reviewOutcome(
  from: CaseStatus,
  action: ReviewAction,
  code: string,
): ReviewOutcome | null {
  if (!REVIEWABLE.includes(from)) return null;
  if (!(REVIEW_REASONS[action] as readonly string[]).includes(code)) return null;
  const safe = (REASONS as readonly string[]).includes(code) ? (code as Reason) : null;
  switch (action) {
    case "approve":
      return { status: "verified", reason: null, extraAttempt: false, escalated: false };
    case "reject":
      return { status: "rejected", reason: safe, extraAttempt: false, escalated: false };
    case "request_resubmission":
    case "provider_issue":
      return { status: "not_started", reason: safe, extraAttempt: true, escalated: false };
    case "escalate":
      return {
        status: from,
        reason: "manual_review_required",
        extraAttempt: false,
        escalated: true,
      };
  }
}

/** Days after a rejection the subject may appeal, once per case. */
export const APPEAL_WINDOW_DAYS = 30;

export type AppealRefusal = "not_rejected" | "already_appealed" | "window_closed";

/** Why the subject may not appeal, or null when they may. */
export function appealRefusal(
  status: CaseStatus,
  rejectedAt: Date,
  appealsSoFar: number,
  now = new Date(),
): AppealRefusal | null {
  if (status !== "rejected") return "not_rejected";
  if (appealsSoFar > 0) return "already_appealed";
  if (now.getTime() - rejectedAt.getTime() > APPEAL_WINDOW_DAYS * 86_400_000)
    return "window_closed";
  return null;
}
