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

/** A person the academy's business check needs (director, UBO, representative …). */
export interface BusinessVerificationParty {
  id: string;
  role: string;
  userId: string;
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
}

export interface VerificationApi {
  /** `GET /verification/mine` — the caller's own checks in the active academy, newest first. */
  myVerificationChecks(): Promise<{ items: VerificationCaseSummary[] }>;
  /** `GET /verification/business` — owner / admin only. */
  businessVerification(): Promise<BusinessVerification>;
  /** `POST /verification/business` — open (or reuse) the academy's business check. */
  openBusinessVerification(input: Idempotent): Promise<BusinessVerification>;
  /**
   * Record the caller's consent to the notice they saw, then start a provider session for a
   * case they act for (their own, or the business case as owner / admin). Open `launchUrl`.
   */
  startVerificationCheck(
    input: Idempotent & {
      caseId: string;
      noticeVersion: string;
      locale: string;
      /** https only; where the provider sends the person back. */
      returnUrl: string;
    },
  ): Promise<{ launchUrl: string }>;
  /** `GET /verification/badges` — at most 100 user ids (usr_…). */
  verificationBadges(userIds: readonly string[]): Promise<{ items: VerificationBadge[] }>;
  /** `POST /verification/requests` — owner / admin only; the server checks the member's grants. */
  requestVerification(
    input: Idempotent & { subjectUserId: string; purpose: RequestablePurpose },
  ): Promise<VerificationRequestResult>;
}
