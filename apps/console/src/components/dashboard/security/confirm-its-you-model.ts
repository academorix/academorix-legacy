import type { UnlockFactors } from "@academorix/web-ui/lock";

/*
 * Pure rules for the "Confirm it's you" dialog (ACA-2769): which ways to offer, from the server's
 * answer about the account (`GET /identity/me/security`). A way the account lacks is never offered.
 *
 *   - the passkey: the account has one (it runs only where this browser can make a passkey prompt);
 *   - the authenticator code: two-step verification is on;
 *   - a backup code: unused ones are left (they prove an enrolled factor, never stand alone);
 *   - the code emailed to the member's own address: only an account with neither a passkey nor an
 *     authenticator app. The server refuses it to anyone else, to operators and Oversight
 *     officials, and for an act that needs more than the mailbox (it answers
 *     `step_up_authenticator_required` for those, which this dialog never opens for).
 */

/** The part of `GET /identity/me/security` the dialog reads. */
export interface SecurityFactsLike {
  passkeys: number;
  totp: boolean | null | undefined;
  backupCodesRemaining?: number | null;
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
    backup: (passkey || totp) && (s.backupCodesRemaining ?? 0) > 0,
    passkeyUsable,
    emailCode: !passkey && !totp,
  };
}
