/*
 * Verified badges (backlog 16.6 / 17.6, `GET /verification/badges`, services/platform/verification):
 * yes / no per member of the caller's academy — an identity check passed, or a UAE PASS SOP2/3
 * login. Display only: a badge never grants access, and never carries the Emirates ID number.
 */

export interface VerificationBadge {
  userId: string;
  verified: boolean;
  /** When a check passed (ISO); null for UAE PASS and for unverified members. */
  verifiedAt: string | null;
}

export interface VerificationApi {
  /** `GET /verification/badges` — at most 100 user ids (usr_…). */
  verificationBadges(userIds: readonly string[]): Promise<{ items: VerificationBadge[] }>;
}
