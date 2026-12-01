/*
 * The reserved "unset" value of an application secret (ACA-2736). Pure: no Encore import, so the
 * rule files and their plain unit tests use it directly.
 *
 * Some secret managers cannot hold an empty value, so a secret whose feature is off is set to the
 * exact text `unset` in staging and production until the feature is switched on. Every reader
 * treats it exactly like an empty value: the secret is missing. `readAppSecret()` (lib/secrets.ts)
 * applies it to every secret it reads; a value injected by a test or a preview goes through
 * `presentSecret()` too, so the sentinel never authenticates a request or signs anything.
 *
 * The match is exact: no trimming, no case folding ("Unset" and " unset" are ordinary values).
 * Never log or echo a secret value, the sentinel included, and never name it in a user-facing error.
 */

/** The reserved value of a secret whose feature is off: read as missing, exactly like empty. */
export const UNSET_SECRET = "unset";

/**
 * A secret's value when it is really set: undefined for no value, an empty value, or the exact
 * reserved `"unset"` (no trim, no case folding); any other value passes through unchanged.
 */
export function presentSecret(v: string | null | undefined): string | undefined {
  if (!v || v === UNSET_SECRET) return undefined;
  return v;
}
