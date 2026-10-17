/*
 * Spec 044 — the member's own sign-in factors and the active academy's requirement
 * (`GET /identity/me/security`, services/platform/identity/security.ts). Enrolment itself goes through
 * `@academorix/identity` (Better Auth); this is the status both apps' security step and
 * "Sign-in & security" pages read.
 */

export interface MySecurity {
  passkeys: number;
  /** Two-step verification (TOTP) is on. */
  totp: boolean;
  /** Unused backup codes; null when two-step is off. */
  backupCodesRemaining: number | null;
  /** required: the active academy's Security Policy covers a role the member holds there. */
  requirement: "none" | "recommended" | "required";
  /** required and not yet enrolled: when the grace period ends (ISO). */
  graceEndsAt: string | null;
  /** required and the grace period is over. */
  enrolmentDue: boolean;
  /** Factors that satisfy the requirement. */
  accepted: ("totp" | "passkey")[];
}

/** One of the member's own sign-ins (BL 12.10). */
export interface SignInEvent {
  /** ISO time of the sign-in. */
  at: string;
  /** Coarse labels only ("Chrome", "macOS"); never a user agent or IP. */
  browser: string | null;
  os: string | null;
  /** First time this device signed in to the account. */
  newDevice: boolean;
}

export interface SignInHistoryPage {
  items: SignInEvent[];
  nextCursor: string | null;
}

export interface SecurityApi {
  /** `GET /identity/me/security` — the caller's factors and the active academy's requirement. */
  mySecurity(): Promise<MySecurity>;
  /** `GET /identity/me/security/history` — the caller's recent sign-ins, newest first. */
  mySignInHistory(q?: { cursor?: string; limit?: number }): Promise<SignInHistoryPage>;
}
