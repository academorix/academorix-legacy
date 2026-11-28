/*
 * The single sign-on step-up's rules (AuthRealmStates F), pure so each is tested on its own
 * (sso-step-up-rule.test.ts); sso-step-up.ts applies them.
 *
 *   who           the provider's verified answer must name the person who ASKED (the state's
 *                 `started_by`): by the subject already linked to the connection, else by an
 *                 address on one of the connection's verified domains that is that person's. A
 *                 linked subject decides on its own: a linked subject naming someone else is a
 *                 refusal even when the address would match.
 *   where back    only a path of the realm host the step-up started on (a host the realm owns,
 *                 checked when it starts); the outcome travels in the fragment, never a token.
 */

/** What the provider's answer proved, as identity reads it. */
export interface StepUpProof {
  /** The person the answer's subject is linked to on this connection (`usr_…`), if any. */
  linkedUserId: string | null;
  /** The person whose address the answer carries (`usr_…`), if any. */
  emailUserId: string | null;
  /** That address is on one of the connection's verified domains. */
  emailOnDomain: boolean;
}

/** Whether the answer confirms the person who started the step-up (and nobody else). */
export function stepUpConfirms(startedBy: string | null, proof: StepUpProof): boolean {
  if (!startedBy) return false;
  if (proof.linkedUserId) return proof.linkedUserId === startedBy;
  return proof.emailOnDomain && proof.emailUserId === startedBy;
}

const PATH = /^\/(?!\/)[A-Za-z0-9\-._~/%=&?]{0,511}$/;

/** A path of the realm host to come back to: a plain absolute path, else `/`. */
export function safeStepUpPath(raw: string | null | undefined): string {
  const path = (raw ?? "").trim().split("#")[0] ?? "";
  return PATH.test(path) && !path.includes("//") && !path.includes("\\") ? path : "/";
}

export type StepUpOutcome = "confirmed" | "failed";

/** Where the browser lands after the provider: the realm host's path, the outcome in the fragment. */
export function stepUpReturnUrl(
  host: string,
  path: string | null,
  outcome: StepUpOutcome,
  reason: string | null = null,
): string {
  const fragment = new URLSearchParams({ sso_step_up: outcome });
  if (reason) fragment.set("reason", reason);
  return `https://${host}${safeStepUpPath(path)}#${fragment.toString()}`;
}

/*
 * A real re-authentication (auth realm r2, verifier item 2). A step-up that the provider answers
 * from a session it already holds proves nothing new, so the round trip asks the provider to sign
 * the person in again and the answer has to show it did:
 *
 *   OIDC   the authorization request carries `prompt=login` and `max_age=0`; the ID token must then
 *          carry `auth_time` (OpenID Connect Core 3.1.2.1 makes it required when `max_age` is sent).
 *   SAML   the AuthnRequest carries `ForceAuthn="true"`; the signed assertion's AuthnStatement
 *          carries `AuthnInstant`.
 *
 * Either way the moment of sign-in must fall inside this very round trip: not before the step-up
 * started (minus clock skew) and not in the future (plus clock skew). A stale or missing moment is
 * refused and nothing is stamped (`not_reauthenticated`).
 */

/** Clock skew allowed either way between us and the provider, as for the answer itself. */
export const REAUTH_SKEW_MS = 120_000;

/** Ask an OIDC provider for a fresh sign-in on this authorization request. */
export function applyForceReauth(url: URL): URL {
  url.searchParams.set("prompt", "login");
  url.searchParams.set("max_age", "0");
  return url;
}

/** The ID token's `auth_time` (seconds since the epoch) in milliseconds, or null. */
export function authTimeOf(claims: Record<string, unknown>): number | null {
  const v = claims["auth_time"];
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v * 1000) : null;
}

const AUTHN_INSTANT =
  /<(?:[\w-]+:)?AuthnStatement\b[^>]*?\bAuthnInstant\s*=\s*"([0-9T:.\-+Z]{10,40})"/;

/** The signed assertion's AuthnStatement `AuthnInstant` in milliseconds, or null. */
export function authnInstantOf(assertionXml: string): number | null {
  const m = AUTHN_INSTANT.exec(assertionXml);
  const at = m?.[1] ? Date.parse(m[1]) : Number.NaN;
  return Number.isFinite(at) ? at : null;
}

/** Whether the provider signed the person in during this round trip (pure; see above). */
export function reauthenticatedSince(
  authAt: number | null | undefined,
  startedAt: number,
  now: number,
): boolean {
  if (typeof authAt !== "number" || !Number.isFinite(authAt)) return false;
  return authAt >= startedAt - REAUTH_SKEW_MS && authAt <= now + REAUTH_SKEW_MS;
}
