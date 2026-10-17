/*
 * Identity verification as the console sees it (row 17.6, services/platform/verification):
 * an owner / admin asks a staff member or guardian to verify, and profiles show a verified badge.
 * A badge is display only — it never grants access; the person still consents and starts the
 * check themselves.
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
  /** ISO time of the verification behind the badge, null when not verified. */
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
  /** `GET /verification/badges` — yes / no per member of the academy (at most 100 ids). */
  verificationBadges(userIds: readonly string[]): Promise<readonly VerificationBadge[]>;
  /** `POST /verification/requests` — owner / admin only; the server checks the member's grants. */
  requestVerification(
    input: Idempotent & { subjectUserId: string; purpose: RequestablePurpose },
  ): Promise<VerificationRequestResult>;
}
