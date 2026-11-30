import type { UnlockFactors } from "./unlock-flow";
import { passkeysUsableHere } from "./webauthn";

/*
 * The server's answer about the account's factors (`GET /identity/me/security`) as the second step
 * reads it (ACA-2901). Only what the server said: the account has a passkey, an authenticator app,
 * unused backup codes (issued with either factor, ACA-2707). Whether the emailed code may confirm
 * is never worked out here: the way is always offered and the server answers when it is asked
 * for. `passkeyUsable` is this page's own fact (WebAuthn in a secure context), not the account's.
 */

/** The parts of `GET /identity/me/security` read here. */
export interface SecurityFactsLike {
  passkeys: number;
  totp: boolean;
  backupCodesRemaining: number | null;
}

export function unlockFactorsOf(
  s: SecurityFactsLike,
  passkeyUsable: boolean = passkeysUsableHere(),
): UnlockFactors {
  return {
    passkey: s.passkeys > 0,
    totp: s.totp === true,
    // Backup codes come with any second factor, a passkey too (ACA-2707).
    backupCodes: (s.totp === true || s.passkeys > 0) && (s.backupCodesRemaining ?? 0) > 0,
    passkeyUsable,
  };
}
