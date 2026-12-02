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
 *
 * A sign-in with the provider's ID token makes its session at `/sign-in/social` itself, with no
 * callback (auth realm r2, verifier item 5): the console's Google One Tap (`google_token`) and the
 * phone app's native Apple and Google sheets (apps/academorix/mobile/src/functions/social-sign-in.function.ts) send
 * `{ provider, idToken: { token } }` and Better Auth verifies the token there. Such a create is
 * mapped by the body's provider, and only when the body carries an ID token: without one the
 * endpoint answers a redirect and makes no session.
 */

/** Endpoints whose template is the whole answer. */
const EXACT: ReadonlyMap<string, SignInMethod> = new Map<string, SignInMethod>([
  ["/sign-in/email", "password"],
  ["/two-factor/verify-totp", "password"],
  ["/two-factor/verify-backup-code", "password"],
  // ACA-2770: a trusted device skipped the second step of a password sign-in (no factor recorded).
  ["/trusted-device/sign-in", "password"],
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

/** The endpoint that makes a session from a provider's ID token (no redirect, no callback). */
const ID_TOKEN_PATH = "/sign-in/social";

/** What the session create hook knows about the endpoint: Better Auth's `ctx.path`, `ctx.params` and `ctx.body`. */
export interface SignInRoute {
  path?: string | null;
  params?: unknown;
  body?: unknown;
}

/** A field of an object, read without trusting its shape. */
function fieldOf(from: unknown, key: string): unknown {
  if (typeof from !== "object" || from === null) return undefined;
  const value: unknown = Object.getOwnPropertyDescriptor(from, key)?.value;
  return value;
}

/** A string route parameter, read without trusting the shape of `params`. */
function paramOf(params: unknown, key: string): string | null {
  const value = fieldOf(params, key);
  return typeof value === "string" ? value : null;
}

/** The provider of an ID-token sign-in (`{ provider, idToken: { token } }`), or null. */
function idTokenProviderOf(body: unknown): string | null {
  const provider = fieldOf(body, "provider");
  const token = fieldOf(fieldOf(body, "idToken"), "token");
  return typeof provider === "string" && typeof token === "string" && token.length > 0
    ? provider
    : null;
}

/** The method a session created by this Better Auth endpoint was signed in with, or null. */
export function signInMethodFor(route: SignInRoute | null | undefined): SignInMethod | null {
  const path = route?.path;
  if (!path) return null;
  const exact = EXACT.get(path);
  if (exact) return exact;
  if (path === ID_TOKEN_PATH) {
    const provider = idTokenProviderOf(route.body);
    return provider ? (BY_PROVIDER.get(provider) ?? null) : null;
  }
  const key = CALLBACK_TEMPLATES.get(path);
  if (!key) return null;
  const provider = paramOf(route.params, key);
  return provider ? (BY_PROVIDER.get(provider) ?? null) : null;
}
