import type { Id } from "@academorix/domain";

import type { Idempotent } from "../idempotency";

/*
 * Spec 044 — the member's own sign-in factors and the active academy's requirement
 * (`GET /identity/me/security`, services/id/identity/src/modules/security/actions/security.action.ts). Enrolment itself goes through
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
  /**
   * The emailed code may confirm a step-up for this caller now (ACA-2901 f3): never for an
   * operator. A "Confirm it's you" lists "Code by email" only when this is true (CTO ruling 30
   * Nov). Absent (an older server) reads as no.
   */
  emailCode?: boolean;
  /**
   * The emailed code may unlock this caller's locked session (the lock screen): also, whatever the
   * flag, for a member whose only factor is a passkey; never for an operator (CTO ruling 30 Nov).
   * The lock screen lists "Code by email" only when this is true. Absent reads as no.
   */
  emailCodeUnlock?: boolean;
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

/** How a sign-in went (ACA-2771). */
export type SignInOutcome = "succeeded" | "password_failed" | "locked";

/** A row of the member's own history: a sign-in or a refused password try, last 90 days (ACA-2771). */
export interface MySignInEvent extends SignInEvent {
  /** `password`, `passkey`, `email_link`, `email_code`, `google`, `apple`, `uae_pass`, `sso`; null when not recorded. */
  method: string | null;
  /** ISO 3166 country code from the edge (a country only); null when unknown. */
  country: string | null;
  outcome: SignInOutcome;
}

export interface SignInHistoryPage {
  items: MySignInEvent[];
  nextCursor: string | null;
}

/** What `changeMyPassword` answers (ACA-2771). */
export interface PasswordChanged {
  /** Other sessions the change signed out. */
  signedOutOthers: number;
  /** The account had no password and set its first one. */
  firstPassword: boolean;
}

/** The member's waiting address change and the last change's undo window (ACA-2771). */
export interface MyEmailChange {
  pending: {
    newEmail: string;
    proposedBy: "self" | "academy";
    academyId: string | null;
    academyName: string | null;
    expiresAt: string;
  } | null;
  undoUntil: string | null;
  managedBySso: boolean;
}

/** What `changeMyEmail` answers: where the code went and until when it works. */
export interface EmailChangeStarted {
  sentTo: string;
  expiresAt: string;
}

/** What `confirmMyEmail` answers: the address now, and the previous one's undo window. */
export interface EmailChanged {
  email: string;
  undoUntil: string;
  /** A bearer app's replaced session token (never for a cookie session). */
  sessionToken?: string;
}

/** What the undo link answers. */
export interface EmailChangeUndone {
  restored: true;
  recovery: "reset_link_sent" | "ops_recovery";
}

/** What `proposeStaffEmail` answers. */
export interface StaffEmailProposal {
  userId: string;
  expiresAt: string;
}

/** This academy's waiting proposal for a staff member. */
export interface StaffEmailProposalStatus {
  pending: { newEmail: string; proposedAt: string; expiresAt: string } | null;
}

/** A device the member trusted: the next password sign-in there skips the second step (ACA-2770). */
export interface TrustedDevice {
  id: string;
  /** Coarse: "Chrome", "Academorix app". */
  browser: string;
  /** Coarse: "macOS", "iOS"; null when unknown. */
  os: string | null;
  client: "web" | "app";
  createdAt: string;
  lastUsedAt: string | null;
  /** When it stops being trusted. */
  expiresAt: string;
  /** The device this request came from. */
  current: boolean;
}

/** The member's trusted devices and how many days the policy offers now (0: never offered). */
export interface MyTrustedDevices {
  devices: TrustedDevice[];
  offerDays: number;
}

/** What `trustThisDevice` answers (a browser's token is only in its cookie). */
export interface TrustedThisDevice {
  expiresAt: string;
  days: number;
  /** The phone app's token, for its secure storage; never for a browser. */
  deviceToken?: string;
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
  /**
   * `POST /identity/me/password` — change (or set a first) password: the current one, or a fresh
   * second step for an account without one; other devices signed out unless kept (ACA-2771).
   */
  changeMyPassword(
    input: Idempotent & {
      currentPassword?: string;
      newPassword: string;
      signOutOtherDevices?: boolean;
    },
  ): Promise<PasswordChanged>;
  /** `GET /identity/me/email/change` — the waiting address change and the undo window (ACA-2771). */
  myEmailChange(): Promise<MyEmailChange>;
  /** `POST /identity/me/email/change` — after a fresh second step, a code to the new address. */
  changeMyEmail(input: Idempotent & { newEmail: string }): Promise<EmailChangeStarted>;
  /** `POST /identity/me/email/confirm` — the code from the new address changes it. */
  confirmMyEmail(input: Idempotent & { code: string }): Promise<EmailChanged>;
  /** `DELETE /identity/me/email/change` — withdraw the waiting change. */
  cancelMyEmailChange(input: Idempotent): Promise<{ cancelled: boolean }>;
  /** `POST /identity/email/undo` — "This wasn't me" from the previous address (no session). */
  undoEmailChange(input: Idempotent & { token: string }): Promise<EmailChangeUndone>;
  /** `POST /identity/staff/:userId/email/propose` — an owner or admin proposes (`staff.email.propose`). */
  proposeStaffEmail(
    input: Idempotent & { userId: Id<"user">; newEmail: string },
  ): Promise<StaffEmailProposal>;
  /** `GET /identity/staff/:userId/email/proposal` — this academy's waiting proposal. */
  staffEmailProposal(userId: Id<"user">): Promise<StaffEmailProposalStatus>;
  /** `DELETE /identity/staff/:userId/email/proposal` — withdraw this academy's proposal. */
  withdrawStaffEmailProposal(
    input: Idempotent & { userId: Id<"user"> },
  ): Promise<{ withdrawn: boolean }>;
  /**
   * `POST /identity/me/trusted-devices` — trust this device right after a sign-in with the
   * authenticator app (ACA-2770, behind identity.trustedDevices). A browser gets an HttpOnly cookie;
   * the phone app gets `deviceToken` for its secure storage.
   */
  trustThisDevice(input: Idempotent): Promise<TrustedThisDevice>;
  /** `GET /identity/me/trusted-devices` — the member's trusted devices (ACA-2770). */
  myTrustedDevices(input?: { deviceToken?: string }): Promise<MyTrustedDevices>;
  /** `DELETE /identity/me/trusted-devices/:id` — "Forget this device" (ACA-2770). */
  forgetMyTrustedDevice(input: Idempotent & { id: string }): Promise<{ forgotten: boolean }>;
  /** `DELETE /identity/me/trusted-devices` — "Forget all devices" (ACA-2770). */
  forgetMyTrustedDevices(input: Idempotent): Promise<{ forgotten: number }>;
}
