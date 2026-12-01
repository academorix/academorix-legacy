import type { UnlockFactors } from "@academorix/web-ui/lock";

/*
 * Pure rules for the "Confirm it's you" dialog (ACA-2769): which ways to offer, from the server's
 * answer about the account (`GET /identity/me/security`). CTO ruling (30 Nov, ACA-2901 vs ACA-2765):
 * exactly the factors the account HAS and the server WILL ACCEPT for this action, so a way the
 * account lacks is never offered and the emailed code only on the server's word:
 *
 *   - the passkey: the account has one (it runs only where this browser can make a passkey prompt);
 *   - the authenticator code: two-step verification is on;
 *   - a backup code: unused ones are left (they prove an enrolled factor, never stand alone);
 *   - the code emailed to the member's own address: only when the server's step-up answer
 *     (`emailCode`) says it may confirm: always for an account with neither a passkey nor an
 *     authenticator app; for one with a factor only while `identity.emailStepUpForEnrolled` is on;
 *     never for operators and Oversight officials, nor for an act that needs more than the mailbox
 *     (it answers `step_up_authenticator_required` for those, which this dialog never opens for).
 *     An older server that sends no answer reads as no. The page never works it out itself.
 */

/** The part of `GET /identity/me/security` the dialog reads. */
export interface SecurityFactsLike {
  passkeys: number;
  totp: boolean | null | undefined;
  backupCodesRemaining?: number | null;
  /** The server says the emailed code may confirm a step-up for this caller. */
  emailCode?: boolean;
}

/** The ways to offer, or null while the account's factors are not known yet. */
export function confirmFactorsOf(
  s: SecurityFactsLike | null | undefined,
  passkeyUsable: boolean,
): UnlockFactors | null {
  if (!s) return null;
  const passkey = s.passkeys > 0;
  const totp = s.totp === true;
  return {
    passkey,
    totp,
    // Backup codes prove an enrolled factor; without one the server takes none.
    backupCodes: (passkey || totp) && (s.backupCodesRemaining ?? 0) > 0,
    passkeyUsable,
    emailCode: s.emailCode === true,
  };
}
