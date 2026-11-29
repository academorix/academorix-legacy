/*
 * Provider-neutral verification domain (backlog 17.3/17.4): Academorix-owned statuses and reason
 * codes, the versioned policy engine and the provider capability interfaces. Provider status
 * names never leave an adapter.
 */

import {
  DEFAULT_VERIFICATION_POLICY,
  type VerificationCountry,
  type VerificationPolicy,
} from "./src/modules/cases/functions/policy.function";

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
  | "abandoned"
  | "linked_persons_pending";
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
  "linked_persons_pending",
];

// Literal union: the Encore parser rejects `(typeof X)[number]` in API types.
export type Purpose = "staff_onboarding" | "guardian_step_up" | "tenant_admin" | "business_payouts";
/** Purposes a person may open for themselves; `business_payouts` is opened by the KYB flow only. */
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
export const POLICY_VERSION = "2026-11-v2";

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

/** Roles that work with children: checked only where the academy turned staff checks on. */
const CHILD_CONTACT_ROLES = ["coach", "staff", "medical", "dsl"];

/**
 * Who is checked, and where (ACA-704, ID-D18, the CTO's decision; the values are the
 * `verification.*` settings read by policy-read.ts, the defaults in policy.ts):
 *   - a minor never is, whatever the settings say;
 *   - a claimed country must be on (UAE at launch; Saudi Arabia configured but off); with no
 *     country claimed, at least one country must be on;
 *   - the academy owner (`tenant_admin`, owner role) while `academy_owner` is a KYC subject;
 *   - payout beneficiaries and signatories through the academy's KYB case (`business_payouts`;
 *     which party roles are required is `kybRequiredRoles`);
 *   - staff who work with children (`staff_onboarding`) only where the academy turned
 *     `verification.kyc.childContactStaff` on (off by default);
 *   - a guardian only through an explicit, policy-driven step-up.
 */
export function evaluatePolicy(
  i: PolicyInput,
  p: VerificationPolicy = DEFAULT_VERIFICATION_POLICY,
): PolicyDecision {
  const v = POLICY_VERSION;
  if (i.subjectIsMinor) return { allowed: false, version: v, code: "minor_subject" };
  if (i.country ? !p.countries.includes(i.country as VerificationCountry) : !p.countries.length)
    return { allowed: false, version: v, code: "country" };
  const needed =
    i.purpose === "guardian_step_up" || // asked for explicitly by a policy-driven step-up
    i.purpose === "business_payouts" || // a person linked to the academy's KYB case
    (i.purpose === "staff_onboarding" &&
      p.childContactStaff &&
      i.roles.some((r) => CHILD_CONTACT_ROLES.includes(r))) ||
    (i.purpose === "tenant_admin" &&
      p.subjects.includes("academy_owner") &&
      i.roles.includes("owner"));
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

/* ---- Business verification (KYB) ---- */

// Literal union: the Encore parser rejects `(typeof X)[number]` in API types.
export type PartyRole =
  | "director"
  | "officer"
  | "shareholder"
  | "ubo"
  | "authorized_representative";
export const PARTY_ROLES: readonly PartyRole[] = [
  "director",
  "officer",
  "shareholder",
  "ubo",
  "authorized_representative",
];
export const isPartyRole = (v: unknown): v is PartyRole => PARTY_ROLES.includes(v as PartyRole);

/**
 * Parties whose own KYC the KYB policy requires before the business counts as verified; the rest
 * are recorded only. ACA-704: signatories (the authorized representative) and payout
 * beneficiaries (UBOs), each while it is a `verification.kyc.subjects` entry. This list is the
 * decided default; the service reads the live one through `kybRequiredRoles(policy)`.
 */
export const KYB_REQUIRED_ROLES: readonly PartyRole[] = ["authorized_representative", "ubo"];

export function kybRequiredRoles(p: VerificationPolicy = DEFAULT_VERIFICATION_POLICY): PartyRole[] {
  return KYB_REQUIRED_ROLES.filter((r) =>
    p.subjects.includes(r === "ubo" ? "payout_beneficiary" : "signatory"),
  );
}

/** Where a party row came from: the provider's registry / document result, or an owner / admin. */
export type PartySource = "registry" | "document" | "declared";

/**
 * A person the provider's KYB result names for the entity. Minimal by design: the role, an opaque
 * keyed `ref` (stable per person, not reversible to a name) and, only transiently, the email used
 * to match an academy member. It is never stored beyond `ref` + `role`.
 */
export interface KybPerson {
  ref: string;
  role: PartyRole;
  source: "registry" | "document";
  /** Used only to match a member; dropped before anything is stored. */
  email: string | null;
}

/** Required roles with no party that has a subject user yet (the owner must invite / link them). */
export function missingRequiredRoles(
  parties: readonly { role: PartyRole; hasSubject: boolean }[],
  required: readonly PartyRole[] = KYB_REQUIRED_ROLES,
): PartyRole[] {
  return required.filter((r) => !parties.some((p) => p.role === r && p.hasSubject));
}

export interface PartyState {
  required: boolean;
  /** The linked person's KYC case status; null = no case yet. */
  status: CaseStatus | null;
}

/**
 * The business case's status from the provider's entity result and its linked people (plan
 * §4.2.1 step 8): verified only when the entity is verified AND every required person is. While
 * people are still verifying, the case waits (`in_progress`, `linked_persons_pending`); a required
 * person who failed sends it to a reviewer, who can ask for another person.
 */
export function aggregateKyb(
  entity: CaseStatus,
  entityReason: Reason | null,
  parties: readonly PartyState[],
): { status: CaseStatus; reason: Reason | null } {
  if (entity !== "verified") return { status: entity, reason: entityReason };
  const required = parties.filter((p) => p.required);
  if (required.some((p) => p.status && isTerminal(p.status) && p.status !== "verified"))
    return { status: "needs_review", reason: "manual_review_required" };
  if (required.every((p) => p.status === "verified")) return { status: "verified", reason: null };
  return { status: "in_progress", reason: "linked_persons_pending" };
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
  /**
   * The people a signed KYB webhook names for the entity (registry / document result); empty for
   * KYC events and for results without people. Call only after `verifyWebhook` accepted the body.
   */
  businessPeople?(rawBody: string): KybPerson[];
}

/**
 * Business (KYB) sessions: a separate capability — not every KYC provider verifies companies.
 * Results arrive through the same signed webhook as KYC (`IndividualVerificationProvider.verifyWebhook`).
 */
export interface BusinessVerificationProvider {
  readonly key: string;
  createSession(input: CreateIndividualSessionInput): Promise<ProviderSession>;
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

/**
 * Where the provider may send the person back: https, or a loopback http URL outside production
 * (local development runs on plain-http localhost).
 */
export function returnUrlAllowed(url: string, production: boolean): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol === "https:") return true;
  return (
    !production &&
    u.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)
  );
}
