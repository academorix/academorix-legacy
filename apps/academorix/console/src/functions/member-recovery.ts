/*
 * The browser's half of a member's self-serve recovery (ACA-2768). The page keeps one thing between
 * asking for the code and typing it: a random verifier, in memory only. The server stores only its
 * SHA-256 (the challenge), so the emailed code works in this tab and nowhere else.
 */

const toBase64Url = (bytes: Uint8Array): string => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/** A fresh verifier: 32 random bytes, base64url (43 characters). */
export function newRecoveryVerifier(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

/** The challenge the server stores: SHA-256 of the verifier, base64url. */
export async function recoveryChallengeOf(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return toBase64Url(new Uint8Array(digest));
}

/** How a recovery step failed, for its one line: a rate limit and a lost connection differ. */
export type RecoveryFailure = "rate_limited" | "network" | "not_available" | "wrong";

export function recoveryFailure(e: {
  rateLimited: boolean;
  network: boolean;
  code: string | null;
}): RecoveryFailure {
  if (e.network) return "network";
  if (e.rateLimited) return "rate_limited";
  if (e.code === "identity_member_recovery_not_available") return "not_available";
  return "wrong";
}
