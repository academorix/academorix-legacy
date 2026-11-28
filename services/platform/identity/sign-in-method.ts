import type { SignInMethod } from "@academorix/domain";

/*
 * How a session was made, from the Better Auth endpoint that created it (sign-in by realm, step e).
 * A second-factor step creates the session after a password, so it counts as `password`. Paths
 * not listed (phone codes, dev sign-in, a session re-issued by a settings change) answer null:
 * a realm that requires a method refuses such a session on its hosts.
 *
 * Better Auth 1.7.25 hands the session create hook the ROUTE TEMPLATE as `ctx.path`, never the
 * address that was called: every OAuth answer (Google, Apple, and UAE PASS through the generic
 * OAuth plugin, which uses the same core endpoint) arrives as `/callback/:id`, with the provider in
 * `ctx.params.id`. The generic plugin's own `/oauth2/callback/:providerId` template is read the
 * same way, should a version route it there again. So a callback is mapped by its template AND its
 * provider id; a concrete path such as `/callback/google` never reaches this code (auth realm r5
 * compared against those, and Google, Apple and UAE PASS sessions recorded no method).
 */

/** Endpoints whose template is the whole answer. */
const EXACT: ReadonlyMap<string, SignInMethod> = new Map<string, SignInMethod>([
  ["/sign-in/email", "password"],
  ["/two-factor/verify-totp", "password"],
  ["/two-factor/verify-backup-code", "password"],
  ["/magic-link/verify", "email_link"],
  ["/email-otp/verify-email", "email_code"],
  ["/sign-in/email-otp", "email_code"],
  ["/passkey/verify-authentication", "passkey"],
  ["/sso/redeem", "sso"],
]);

/** OAuth callback templates and the route parameter that names the provider. */
const CALLBACK_TEMPLATES: ReadonlyMap<string, string> = new Map([
  ["/callback/:id", "id"],
  ["/oauth2/callback/:providerId", "providerId"],
]);

/**
 * The provider ids Better Auth knows them by: its social providers `google` and `apple`, and the
 * generic OAuth provider id of UAE PASS (`UAE_PASS_PROVIDER_ID` in uae-pass.ts, held equal by
 * sign-in-method.test.ts; not imported, so this file stays free of the plugin's runtime).
 */
const BY_PROVIDER: ReadonlyMap<string, SignInMethod> = new Map<string, SignInMethod>([
  ["google", "google"],
  ["apple", "apple"],
  ["uaepass", "uae_pass"],
]);

/** What the session create hook knows about the endpoint: Better Auth's `ctx.path` and `ctx.params`. */
export interface SignInRoute {
  path?: string | null;
  params?: unknown;
}

/** A string route parameter, read without trusting the shape of `params`. */
function paramOf(params: unknown, key: string): string | null {
  if (typeof params !== "object" || params === null) return null;
  const value: unknown = Object.getOwnPropertyDescriptor(params, key)?.value;
  return typeof value === "string" ? value : null;
}

/** The method a session created by this Better Auth endpoint was signed in with, or null. */
export function signInMethodFor(route: SignInRoute | null | undefined): SignInMethod | null {
  const path = route?.path;
  if (!path) return null;
  const exact = EXACT.get(path);
  if (exact) return exact;
  const key = CALLBACK_TEMPLATES.get(path);
  if (!key) return null;
  const provider = paramOf(route.params, key);
  return provider ? (BY_PROVIDER.get(provider) ?? null) : null;
}
