/*
 * Provider-neutral verification domain (backlog 17.3 / 17.4): Academorix-owned statuses, reason
 * codes, the KYB aggregation rule and the provider capability interfaces. Provider status names
 * never leave an adapter (`providers/<name>.ts`); everything past it speaks these types.
 */

/* ---- statuses ------------------------------------------------------------------------------- */

export type CaseStatus =
  | "not_required" |
  "not_started" |
  "session_created" |
  "in_progress" |
  "submitted" |
  "pending_provider" |
  "awaiting_user" |
  "needs_review" |
  "verified" |
  "rejected" |
  "expired" |
  "cancelled" |
  "provider_error";
export const CASE_STATUSES: readonly CaseStatus[] = [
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
];

export const isCaseStatus = (v: unknown): v is CaseStatus =>
  CASE_STATUSES.includes(v as CaseStatus);

/** A case in one of these changes again only through a new attempt, a review or re-verification. */
export const TERMINAL_STATUSES: readonly CaseStatus[] = [
  "verified",
  "rejected",
  "expired",
  "cancelled",
];
export const isTerminal = (s: CaseStatus): boolean => TERMINAL_STATUSES.includes(s);

/** Statuses a decision has been reached in (a reviewer may still change `needs_review`). */
const DECIDED: readonly CaseStatus[] = ["verified", "rejected", "needs_review"];

/*
 * The transition table. Provider events arrive out of order and are retried, so anything not
 * listed is ignored. The provider is authoritative on a decision, so every in-flight status may
 * reach a decision directly (a missed "In Progress" must not strand a case). Leaving a decision
 * is only: verified → expired | needs_review, rejected → needs_review | a new attempt.
 */
const NEXT: Record<CaseStatus, readonly CaseStatus[]> = {
  not_required: ["not_started"],
  not_started: ["session_created", "cancelled", "not_required"],
  session_created: [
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
  ],
  in_progress: [
    "awaiting_user",
    "submitted",
    "pending_provider",
    "needs_review",
    "verified",
    "rejected",
    "expired",
    "cancelled",
    "provider_error",
  ],
  awaiting_user: [
    "in_progress",
    "submitted",
    "pending_provider",
    "needs_review",
    "verified",
    "rejected",
    "expired",
    "cancelled",
  ],
  submitted: [
    "pending_provider",
    "awaiting_user",
    "needs_review",
    "verified",
    "rejected",
    "provider_error",
  ],
  pending_provider: [
    "awaiting_user",
    "needs_review",
    "verified",
    "rejected",
    "expired",
    "provider_error",
  ],
  needs_review: ["verified", "rejected", "awaiting_user", "expired", "cancelled"],
  provider_error: [
    "session_created",
    "pending_provider",
    "needs_review",
    "verified",
    "rejected",
    "cancelled",
  ],
  verified: ["expired", "needs_review"],
  rejected: ["needs_review", "session_created"],
  expired: ["session_created"],
  cancelled: ["session_created"],
};

export function canTransition(from: CaseStatus, to: CaseStatus): boolean {
  return NEXT[from].includes(to);
}

/**
 * Where a case goes when the provider reports `to`. A provider that reverses its own decision
 * (approved after declined, or the other way round) never flips the result silently: the case
 * goes to a person (`needs_review`). Null = ignore the event.
 */
export function nextStatus(from: CaseStatus, to: CaseStatus): CaseStatus | null {
  if (from === to) return null;
  if (canTransition(from, to)) return to;
  if (
    (from === "verified" || from === "rejected") &&
    DECIDED.includes(to) &&
    canTransition(from, "needs_review")
  )
    return "needs_review";
  return null;
}

/* ---- reasons -------------------------------------------------------------------------------- */

/** Why a status is what it is; separate from the status. */
export type Reason =
  | "document_expired" |
  "unsupported_document" |
  "document_unreadable" |
  "face_match_failed" |
  "liveness_failed" |
  "possible_duplicate" |
  "data_mismatch" |
  "provider_unavailable" |
  "manual_review_required" |
  "abandoned" |
  "consent_withdrawn" |
  "minor_subject" |
  "registry_match" |
  "registry_mismatch" |
  "registry_unavailable" |
  "company_inactive" |
  "ownership_data_incomplete" |
  "representative_pending" |
  "linked_persons_pending" |
  "linked_person_failed" |
  "authority_not_proven";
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
  "consent_withdrawn",
  "minor_subject",
  // KYB check values (structured, never a substitute for the case status)
  "registry_match",
  "registry_mismatch",
  "registry_unavailable",
  "company_inactive",
  "ownership_data_incomplete",
  "representative_pending",
  "linked_persons_pending",
  "linked_person_failed",
  "authority_not_proven",
];

export const isReason = (v: unknown): v is Reason => REASONS.includes(v as Reason);

/** Anti-fraud signals: reviewers see them; the subject, tenant admins and events never do. */
export const RESTRICTED_REASONS: readonly Reason[] = ["possible_duplicate", "data_mismatch"];

export function safeReasons(reasons: readonly string[]): Reason[] {
  return reasons.filter((r): r is Reason => isReason(r) && !RESTRICTED_REASONS.includes(r));
}

const uniq = <T>(xs: readonly T[]): T[] => [...new Set(xs)];

/* ---- purposes, subjects, parties ------------------------------------------------------------ */

export type Purpose =
  | "staff_onboarding" |
  "guardian_step_up" |
  "tenant_admin" |
  "business_payouts";
export const PURPOSES: readonly Purpose[] = [
  "staff_onboarding",
  "guardian_step_up",
  "tenant_admin",
  "business_payouts",
];
export const isPurpose = (v: unknown): v is Purpose => PURPOSES.includes(v as Purpose);

/** DB vocabulary: a person (KYC) or the academy's legal entity (KYB). */
export type SubjectKind = "individual" | "organization";

export const PURPOSE_SUBJECT: Record<Purpose, SubjectKind> = {
  staff_onboarding: "individual",
  guardian_step_up: "individual",
  tenant_admin: "individual",
  business_payouts: "organization",
};

export type PartyRole =
  | "director" |
  "officer" |
  "shareholder" |
  "ubo" |
  "authorized_representative";
export const PARTY_ROLES: readonly PartyRole[] = [
  "director",
  "officer",
  "shareholder",
  "ubo",
  "authorized_representative",
];

/* ---- normalized provider results ------------------------------------------------------------ */

/** The only person facts we keep. No name, no date of birth, no document number. */
export interface IndividualFacts {
  /** ISO 3166-1 alpha-3 as the provider reports the issuing state. */
  documentCountry?: string;
  /** passport | id_card | driving_licence | residence_permit | other */
  documentType?: string;
  /** YYYY-MM-DD: drives re-verification. */
  documentExpiry?: string;
  /** Derived from the date of birth at the provider, which is then discarded. */
  isAdult?: boolean;
}

/** The only business facts we keep (restricted: owner / operators). */
export interface BusinessFacts {
  /** Legal name as the registry returns it (a company name, not personal data). */
  legalName?: string;
  /** Last 4 characters of the registration number; the full number is never stored. */
  registrationLast4?: string;
  registryCountry?: string;
  registryStatus?: "active" | "inactive" | "unknown";
  /** True when the record came from an official registry (false = manual entry / declared). */
  fromRegistry?: boolean;
  /** The provider's own registry verification outcome. */
  registryVerified?: boolean | null;
  /** Ownership data delivered in full; false/undefined = a coverage gap, never "no owners". */
  ownershipComplete?: boolean;
}

export type CaseFacts = IndividualFacts & BusinessFacts;

export interface PartyUpdate {
  providerPartyId: string;
  entityType: "person" | "company";
  roles: PartyRole[];
  /** Basis points (35 % = 3500); null when not disclosed. */
  ownershipBp: number | null;
  source: "registry" | "declared";
  requiresVerification: boolean;
  skipped: boolean;
  /** The provider's child KYC (or nested KYB) session for this party. */
  childSessionId: string | null;
  childStatus: CaseStatus | null;
  /** The child session was deleted at the provider: it can never settle and never counts as a pass. */
  childDeleted: boolean;
}

export type SessionKind = "individual" | "business";

/** One normalized provider state for a session (from a signed webhook or a decision fetch). */
export interface ProviderUpdate {
  sessionId: string;
  kind: SessionKind;
  status: CaseStatus;
  reasons: Reason[];
  /** The provider's record time; older updates than the last applied change nothing. */
  occurredAt: Date;
  facts: CaseFacts | null;
  /** KYB only: the key people, when the provider sent them. */
  parties: PartyUpdate[] | null;
}

/* ---- KYB aggregation ------------------------------------------------------------------------ */

export interface AggregateInput {
  /** The provider's status for the parent business session. */
  providerStatus: CaseStatus;
  providerReasons: readonly Reason[];
  facts: BusinessFacts;
  parties: readonly AggregateParty[];
}

export interface AggregateParty {
  requiresVerification: boolean;
  skipped: boolean;
  childDeleted: boolean;
  /** The person's own check status (child case), or the provider's when no child case exists. */
  status: CaseStatus | null;
}

/**
 * The parent KYB case is verified only when the provider approved it, the entity was found in an
 * official registry and is active, ownership data is complete, and every person the policy
 * requires has passed their own check. A missing owner / officer is a coverage gap (review), not
 * a pass and not a rejection. A person still verifying keeps the case `awaiting_user`.
 */
export function aggregateBusiness(i: AggregateInput): { status: CaseStatus; reasons: Reason[] } {
  const p = i.providerStatus;
  const base = [...i.providerReasons];
  if (p === "rejected" || p === "expired" || p === "cancelled" || p === "provider_error")
    return { status: p, reasons: uniq(base) };

  const required = i.parties.filter((x) => x.requiresVerification && !x.skipped);
  const failed = required.filter(
    (x) =>
      x.childDeleted ||
      x.status === "rejected" ||
      x.status === "expired" ||
      x.status === "cancelled",
  );
  const reviewing = required.filter((x) => !x.childDeleted && x.status === "needs_review");
  const pending = required.filter(
    (x) =>
      !x.childDeleted &&
      (x.status === null || !(isTerminal(x.status) || x.status === "needs_review")),
  );

  if (p !== "verified" && p !== "needs_review")
    return {
      status: pending.length && p !== "not_started" ? "awaiting_user" : p,
      reasons: uniq([...base, ...(pending.length ? (["linked_persons_pending"] as Reason[]) : [])]),
    };

  const review: Reason[] = [];
  if (p === "needs_review") review.push("manual_review_required");
  if (failed.length) review.push("linked_person_failed");
  if (reviewing.length) review.push("manual_review_required");
  const f = i.facts;
  if (f.fromRegistry !== true) review.push("registry_unavailable");
  else if (f.registryVerified === false) review.push("registry_mismatch");
  if (f.registryStatus === "inactive") review.push("company_inactive");
  else if (f.registryStatus !== "active" && f.fromRegistry === true)
    review.push("registry_unavailable");
  if (f.ownershipComplete !== true) review.push("ownership_data_incomplete");

  if (review.length) return { status: "needs_review", reasons: uniq([...base, ...review]) };
  if (pending.length)
    return { status: "awaiting_user", reasons: uniq([...base, "linked_persons_pending"]) };
  return { status: "verified", reasons: uniq([...base, "registry_match"]) };
}

/* ---- expiry --------------------------------------------------------------------------------- */

/** When a verified result stops being valid: the earlier of the policy period and the document's expiry. */
export function expiryOf(
  verifiedAt: Date,
  validDays: number | null,
  documentExpiry: string | undefined,
): Date | null {
  const byPolicy =
    validDays === null ? null : new Date(verifiedAt.getTime() + validDays * 86_400_000);
  const byDoc =
    documentExpiry && /^\d{4}-\d{2}-\d{2}$/.test(documentExpiry)
      ? new Date(`${documentExpiry}T23:59:59Z`)
      : null;
  if (byPolicy && byDoc) return byPolicy < byDoc ? byPolicy : byDoc;
  return byPolicy ?? byDoc;
}

/* ---- provider interfaces (capabilities explicit: KYC and KYB are not interchangeable) ------- */

export type Locale = "en" | "ar" | "ru";

export interface ProviderSession {
  sessionId: string;
  /** Short-lived hosted-flow URL the client opens; never stored. */
  launchUrl: string;
}

/** A signed provider delivery, already authenticated. */
export interface VerifiedWebhook {
  /** Idempotency key of the delivery (stable across the provider's retries). */
  eventKey: string;
  /** Null for events about something other than a verification session (entity, transaction). */
  update: ProviderUpdate | null;
}

export interface DeleteEvidenceInput {
  providerRef: string;
  /** The subject asked for erasure (purge retained templates too). */
  erasure: boolean;
  /** Our durable reference for the instruction (the evidence id). */
  instructionId: string;
}

export interface ProviderBase {
  readonly key: string;
  /** Signature over the exact body + replay window; null = not authentic, change nothing. */
  verifyWebhook(
    headers: Record<string, string>,
    rawBody: string,
    now?: Date,
  ): VerifiedWebhook | null;
  /** Deletes the session's evidence at the provider; "gone" = it no longer exists there. */
  deleteEvidence(input: DeleteEvidenceInput): Promise<"deleted" | "gone">;
}

export interface CreateIndividualSessionInput {
  /** Opaque, stable subject reference (our user id) — groups a person's sessions at the provider. */
  subjectRef: string;
  /** Our ids only (tenant, case, attempt); echoed back in webhooks. Never personal data. */
  correlation: { tenantId: string; caseId: string; attemptId: string };
  locale: Locale;
  returnUrl: string | null;
}

export interface IndividualVerificationProvider extends ProviderBase {
  createSession(input: CreateIndividualSessionInput): Promise<ProviderSession>;
  /** The authoritative decision (reconciliation when a webhook was lost). */
  getDecision(sessionId: string): Promise<ProviderUpdate>;
}

export interface CreateBusinessSessionInput {
  /** Opaque, stable business reference (our tenant id). */
  subjectRef: string;
  correlation: { tenantId: string; caseId: string; attemptId: string };
  locale: Locale;
  returnUrl: string | null;
  /** Pre-fills the registry search; passed through, never stored in full. */
  expected: { legalName?: string; registryCountry?: string; registrationNumber?: string };
}

export interface BusinessVerificationProvider extends ProviderBase {
  createBusinessSession(input: CreateBusinessSessionInput): Promise<ProviderSession>;
  getBusinessDecision(sessionId: string): Promise<ProviderUpdate>;
}
