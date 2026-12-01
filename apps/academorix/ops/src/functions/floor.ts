/*
 * ACA-2764: the operator floor on the Ops gate (pure helpers, no imports, so they run under
 * `node --test` alone). The server decides (state `enrol`); these only pick what the screen offers.
 */

/** What the account already has (the server's counts, `GET /identity/me/security`). */
export interface FactorsHave {
  passkeys: number;
  totp: boolean;
  /** Unused backup codes. */
  codes: number;
}

/**
 * ACA-2764: what the operator-floor screen offers. Ops opens with two second factors (a passkey
 * and the app, or two passkeys) plus backup codes; the server enforces it (state `enrol`) and this
 * only picks the tiles. Short of two factors: the app (when it is off) and a passkey (another one
 * when the account has one: it must live on a security key or another device). Two factors and no
 * code left: new backup codes. Nothing to offer means the server's answer is about to open Ops.
 */
export function moreOffer(f: FactorsHave): { totp: boolean; passkey: boolean; codes: boolean } {
  const factors = Math.max(0, f.passkeys) + (f.totp ? 1 : 0);
  if (factors < 2) return { totp: !f.totp, passkey: true, codes: false };
  return { totp: false, passkey: false, codes: f.codes <= 0 };
}
