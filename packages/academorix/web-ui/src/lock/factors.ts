import type { UnlockFactors } from "./unlock-flow";
import { passkeysUsableHere } from "./webauthn";

/*
 * The server's answer about the account's factors (`GET /identity/me/security`) as the second step
 * reads it (ACA-2901). Only what the server said: the account has a passkey, an authenticator app,
 * unused backup codes (issued with either factor, ACA-2707), and whether the emailed code may
 * confirm for this caller (`emailCode`). `passkeyUsable` is this page's own fact (WebAuthn in a
 * secure context), not the account's.
 *
 * Which surface reads `emailCode` is the variant (ACA-2901 f3, CTO 30 Nov):
 *   - "always" (the console): "Code by email" is always listed; the server answers when it is
 *     asked for, and its refusal speaks.
 *   - "server" (Ops): listed only when the server's `emailCode` is true, which it never is for an
 *     operator. Absent (an older server) reads as no. Nothing here looks at a role.
 */

/** The parts of `GET /identity/me/security` read here. */
export interface SecurityFactsLike {
  passkeys: number;
  totp: boolean;
  backupCodesRemaining: number | null;
  /** The server says the emailed code may confirm for this caller (never for an operator). */
  emailCode?: boolean;
}

/** How a surface lists "Code by email": always (the console) or as the server answers (Ops). */
export type EmailWay = "always" | "server";

export function unlockFactorsOf(
  s: SecurityFactsLike,
  passkeyUsable: boolean = passkeysUsableHere(),
  emailWay: EmailWay = "always",
): UnlockFactors {
  return {
    passkey: s.passkeys > 0,
    totp: s.totp === true,
    // Backup codes come with any second factor, a passkey too (ACA-2707).
    backupCodes: (s.totp === true || s.passkeys > 0) && (s.backupCodesRemaining ?? 0) > 0,
    passkeyUsable,
    emailCode: emailWay === "always" || s.emailCode === true,
  };
}
