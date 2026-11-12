/*
 * Read-only AuthData (plan 2026-11-11 C10), the pure rule: an AuthData `identity.memberAuthData`
 * issued to a system job (a purpose, `readOnly: true`) may read as the member and nothing else.
 * The middlewares that apply it in every service are in read-only.ts.
 */

const READS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Tag for an internal endpoint (`expose: false`) that writes as its caller (books, posts to the
 * ledger, attaches a file, sends notifications …): a read-only AuthData is refused there. Exposed
 * endpoints need no tag: every exposed write refuses it by method.
 */
export const WRITES_AS_CALLER = "writes-as-caller";
// Encore reads tags statically: endpoints and the middleware spell it as the literal.

export const READ_ONLY_AUTH_REASON = "This sign-in can only read";

/** Whether an AuthData was issued read-only (to a system job, with a purpose). */
export const isReadOnlyAuth = (a: { readOnly?: boolean; purpose?: string | null } | null) =>
  !!a && (a.readOnly === true || (typeof a.purpose === "string" && a.purpose !== ""));

/**
 * Whether a call is refused for a read-only AuthData (`identity.memberAuthData`): an exposed
 * endpoint unless it is a read (GET / HEAD / OPTIONS); an internal one when it writes as its
 * caller (tagged WRITES_AS_CALLER). Every other AuthData passes.
 */
export function refusedForReadOnlyAuth(call: {
  exposed: boolean;
  method: string;
  tags: readonly string[];
  auth: { readOnly?: boolean; purpose?: string | null } | null;
}): boolean {
  if (!isReadOnlyAuth(call.auth)) return false;
  if (call.exposed) return !READS.has(call.method.toUpperCase());
  return call.tags.includes(WRITES_AS_CALLER);
}
