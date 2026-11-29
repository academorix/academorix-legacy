import type { Id } from "@academorix/domain";

import type { Idempotent } from "./idempotency";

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
  /**
   * Unused backup codes (ACA-2764: every account with a passkey or an authenticator app has them);
   * null when the account has no second factor (or they could not be counted).
   */
  backupCodesRemaining: number | null;
  /**
   * The account has a second factor but no unused backup codes: make new ones. Part of the
   * requirement when the academy requires a second step for the member's role.
   */
  backupCodesNeeded: boolean;
  /** required: the active academy's Security Policy covers a role the member holds there. */
  requirement: "none" | "recommended" | "required";
  /** required and not yet enrolled: when the grace period ends (ISO). */
  graceEndsAt: string | null;
  /** required and the grace period is over, or an academy's reset window is open (`resetSetupUntil`). */
  enrolmentDue: boolean;
  /** Factors that satisfy the requirement. */
  accepted: ("totp" | "passkey")[];
  /** The account has a password. Two-step asks for it, so without one: add a passkey or set a password first (an operator-roster account is the exception, N8). */
  hasPassword: boolean;
  /**
   * An owner or admin of the active academy reset the member's second step (ACA-2767) and they have
   * not set up a new one: until this time (ISO) set-up is due now (`enrolmentDue` is true, and the
   * server withholds academy access until they enrol), so every app sends them to set-up first. Null
   * otherwise.
   */
  resetSetupUntil: string | null;
}

/** What `resetStaffSecondStep` answers (ACA-2767). */
export interface StaffSecondStepReset {
  userId: Id<"user">;
  /** The member's set-up window closes at this time (ISO): their next sign-in sets up a new factor. */
  enrolUntil: string;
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

/** A sign-in by one of the active academy's members (row 12.33). */
export interface AcademySignIn extends SignInEvent {
  /** The member (`usr_…`) and their display name. */
  userId: string;
  name: string;
}

export interface AcademySignInsPage {
  items: AcademySignIn[];
  nextCursor: string | null;
}

export interface SecurityApi {
  /** `GET /identity/me/security` — the caller's factors and the active academy's requirement. */
  mySecurity(): Promise<MySecurity>;
  /** `GET /identity/me/security/history` — the caller's recent sign-ins, newest first. */
  mySignInHistory(q?: { cursor?: string; limit?: number }): Promise<SignInHistoryPage>;
  /** `GET /identity/security/sign-ins` — the academy's members' sign-ins (`audit.view`). */
  academySignIns(q?: { cursor?: string; limit?: number }): Promise<AcademySignInsPage>;
  /**
   * `POST /identity/staff/:userId/second-step/reset` — an owner or admin of the whole academy
   * (`staff.security.reset`) removes a staff member's passkeys, authenticator and backup codes and
   * ends their sessions, after a fresh second step of their own and with a reason (ACA-2767).
   */
  resetStaffSecondStep(
    input: Idempotent & { userId: Id<"user">; reason: string },
  ): Promise<StaffSecondStepReset>;
}
