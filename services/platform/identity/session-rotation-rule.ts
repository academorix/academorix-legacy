/*
 * Session token rotation, the pure part (ACA-2769). session-rotation.ts writes the row and builds
 * the answer; these rules decide who is rotated and how the new token reaches the client.
 *
 * Why: a token someone captured BEFORE a step-up, an academy switch or a role change must not
 * carry what came after it (session fixation, a stolen cookie riding an elevation). So the token
 * is replaced at those moments and the old one is refused from then on:
 *
 *   - a step-up (code, backup code, emailed code, passkey) and an academy switch: in the same
 *     request, which answers with the new token;
 *   - a role given or taken (iam `grant-changed`): the member's sessions are marked, every endpoint
 *     but POST /identity/me/session/rotate refuses a marked one with `session_rotation_due`
 *     (lib/principal-guard.ts), and the API client calls it and sends the request again (the old
 *     token does nothing else).
 *
 * How the new token reaches the client, by how the request authenticated:
 *   - a session cookie (the console, Ops): a new `Set-Cookie` for the session cookie, signed the
 *     way Better Auth signs it, same name and attributes. Never in a body JS can read.
 *   - a bearer session token (the frozen desktop console) or the phone app's JWT minted from its
 *     session token: `sessionToken` in the answer's body, which the API client hands to the app's
 *     token store (as it does Better Auth's own `set-auth-token`).
 *   - a session whose token was traded for a refresh family (ACA-2783): never rotated here; its
 *     token is already refused everywhere, and the app's next refresh spends the refresh token.
 *   - an API key, an Impersonation Session, a request without a session: nothing to rotate.
 */

/** Why a token was replaced (`requested`: the client asked with no role change pending). */
export type RotationReason =
  | "step_up"
  | "tenant_switch"
  | "role_change"
  | "requested"
  // ACA-2771: the account's address changed (email-change.ts); always rotated, like `requested`.
  | "email_change";

export type RotationCarrier = "cookie" | "token";

/** How the new token travels back, or null when this caller has no session token to rotate. */
export function rotationCarrier(a: {
  method: string;
  /** The session handle (AuthData `sessionRef`): present = the credential is a session. */
  sessionRef: string | null;
  actingFor?: unknown;
}): RotationCarrier | null {
  if (!a.sessionRef || a.actingFor) return null;
  if (a.method === "session_cookie") return "cookie";
  if (a.method === "bearer" || a.method === "jwt") return "token";
  return null;
}

/** The session cookie's attributes as Better Auth keeps them (`authCookies.sessionToken.attributes`). */
export interface SessionCookieAttributes {
  path?: string;
  domain?: string;
  secure?: boolean;
  httpOnly?: boolean;
  sameSite?: string | boolean;
}

/** `Lax` / `Strict` / `None` as a header spells them (Better Auth defaults to Lax). */
function sameSiteOf(v: string | boolean | undefined): string {
  if (v === true) return "Strict";
  if (typeof v !== "string") return "Lax";
  const lower = v.toLowerCase();
  if (lower === "strict") return "Strict";
  if (lower === "none") return "None";
  return "Lax";
}

/**
 * The `Set-Cookie` value for a session cookie: `name=<signed token, URI-encoded>` with the session's
 * remaining life as `Max-Age` and the attributes Better Auth sets (HttpOnly unless turned off).
 */
export function sessionCookieHeader(o: {
  name: string;
  signedValue: string;
  attributes: SessionCookieAttributes;
  maxAgeSeconds: number;
}): string {
  const parts = [
    `${o.name}=${encodeURIComponent(o.signedValue)}`,
    `Max-Age=${Math.max(0, Math.floor(o.maxAgeSeconds))}`,
    `Path=${o.attributes.path ?? "/"}`,
  ];
  if (o.attributes.domain) parts.push(`Domain=${o.attributes.domain}`);
  if (o.attributes.secure) parts.push("Secure");
  if (o.attributes.httpOnly !== false) parts.push("HttpOnly");
  parts.push(`SameSite=${sameSiteOf(o.attributes.sameSite)}`);
  return parts.join("; ");
}
