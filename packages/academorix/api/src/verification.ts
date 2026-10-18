/*
 * Verified badges (backlog 16.6 / 17.6, `GET /verification/badges`, services/platform/verification):
 * yes / no per member of the caller's academy — an identity check passed, or a UAE PASS SOP2/3
 * login. Display only: a badge never grants access, and never carries the Emirates ID number.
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

export interface VerificationApi {
  /** `GET /verification/badges` — at most 100 user ids (usr_…). */
  verificationBadges(userIds: readonly string[]): Promise<{ items: VerificationBadge[] }>;
  /** `POST /verification/requests` — owner / admin only; the server checks the member's grants. */
  requestVerification(
    input: Idempotent & { subjectUserId: string; purpose: RequestablePurpose },
  ): Promise<VerificationRequestResult>;
}
