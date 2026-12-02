/**
 * The visitor's rate-limit key (ADR 0083 section 6 step 3, A7): a salted hash of the address that
 * changes every day. The address itself is never stored or sent anywhere; only this key reaches
 * the rate-limit namespaces and the Durable Object, for at most the limit window.
 */

/** The visitor's key for `now`'s UTC day: 32 hex characters of SHA-256(salt | day | address). */
export async function visitorKey(
  address: string | null | undefined,
  salt: string,
  now: Date,
): Promise<string> {
  const day = now.toISOString().slice(0, 10);
  const data = new TextEncoder().encode(`${salt}|${day}|${address || "unknown"}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return [...digest]
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
