import type { UnlockFactors } from "./unlock-flow";
import { passkeysUsableHere } from "./webauthn";

/*
 * The server's answer about the account's factors (`GET /identity/me/security`) as the second step
 * reads it (ACA-2901). Only what the server said: the account has a passkey, an authenticator app,
 * unused backup codes (issued with either factor, ACA-2707), and whether the emailed code may
 * confirm for this caller. `passkeyUsable` is this page's own fact (WebAuthn in a secure context),
 * not the account's.
 *
 * CTO ruling (30 Nov, ACA-2901 vs ACA-2765): the choice lists exactly the factors the member HAS
 * and the server WILL ACCEPT for this action. The server answers per action and the page reads the
 * one for what it is doing; it never decides the emailed code itself, never from a role:
 *   - "unlock" (the lock screen of a session that is already signed in): `emailCodeUnlock`. A
 *     passkey-only member always has it (the lock screen's escape, whatever the flag); never an
 *     operator.
 *   - "confirm" (every "Confirm it's you" before a sensitive action): `emailCode`, which for a
 *     member with a passkey or an app follows `identity.emailStepUpForEnrolled` (off in
 *     production); never an operator.
 * An absent answer (an older server) reads as no.
 */

/** The parts of `GET /identity/me/security` read here. */
export interface SecurityFactsLike {
  passkeys: number;
  totp: boolean;
  backupCodesRemaining: number | null;
  /** The server says the emailed code may confirm a step-up for this caller (never an operator). */
  emailCode?: boolean;
  /** The server says the emailed code may unlock this caller's locked session (never an operator). */
  emailCodeUnlock?: boolean;
}

/** What the second step is for: unlocking the lock screen, or confirming a sensitive action. */
export type FactorAction = "unlock" | "confirm";

export function unlockFactorsOf(
  s: SecurityFactsLike,
  passkeyUsable: boolean = passkeysUsableHere(),
  action: FactorAction = "confirm",
): UnlockFactors {
  return {
    passkey: s.passkeys > 0,
    totp: s.totp === true,
    // Backup codes come with any second factor, a passkey too (ACA-2707).
    backupCodes: (s.totp === true || s.passkeys > 0) && (s.backupCodesRemaining ?? 0) > 0,
    passkeyUsable,
    emailCode: action === "unlock" ? s.emailCodeUnlock === true : s.emailCode === true,
  };
}
