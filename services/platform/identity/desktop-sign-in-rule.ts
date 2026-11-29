import type { EnvName } from "../../lib/env-config";

/*
 * Desktop sign-in through the system browser, the pure rules (ACA-1201; no imports that need a
 * running app, so `desktop-sign-in-rule.test.ts` runs them as they are). The endpoints that use
 * them are in `desktop-sign-in.ts`; the Better Auth guard is `desktopWindowGuardPlugin` there.
 *
 *   PKCE        S256 only. `code_challenge_method` is optional for the installed Tauri app, which
 *               never sends it (it always made S256); when it is sent it must be exactly `S256`.
 *               A `plain` challenge cannot pass anyway: the exchange hashes the verifier.
 *   Callback    one address per environment, fixed here: `academorix://auth/callback` in
 *               production, `academorix-staging://auth/callback` in staging (and on a local run or
 *               a test, which are staging's app: apps/desktop README "App identity"). The mint
 *               binds every code to it and answers it, and the console page opens only that
 *               address. A request that names any other address (another environment's scheme,
 *               another path, a query, a different spelling) is refused, at the mint and at the
 *               exchange.
 *   App window  a request to `/auth/*` whose `Origin` is a desktop window (`app://console`,
 *               `tauri://localhost`, the Windows webview's `http(s)://tauri.localhost`, or any
 *               other non-web scheme that is not one of our trusted app schemes) never reaches
 *               Better Auth: it is answered "sign in with your browser" (403,
 *               `SIGN_IN_WITH_BROWSER`), never as a wrong password. Safe methods (GET, HEAD,
 *               OPTIONS) pass: Better Auth's own origin check does not judge them either.
 */

/** The platform flag behind desktop sign-in (a kill switch; OFF in production until ACA-761). */
export const DESKTOP_SIGN_IN_FLAG = "identity.desktopBrowserSignIn";

/** The production app's scheme and the staging app's (apps/desktop `origin.constant.ts`). */
export const DESKTOP_PRODUCTION_SCHEME = "academorix";
export const DESKTOP_STAGING_SCHEME = "academorix-staging";
export type DesktopScheme = typeof DESKTOP_PRODUCTION_SCHEME | typeof DESKTOP_STAGING_SCHEME;

/** The path of the callback link under the app's scheme. */
export const DESKTOP_CALLBACK_PATH = "auth/callback";

/** The one PKCE method the server takes. */
export const DESKTOP_CHALLENGE_METHOD = "S256";

/** The app's scheme in an environment: production's own; everything else is staging's app. */
export function desktopSchemeFor(env: EnvName): DesktopScheme {
  return env === "production" ? DESKTOP_PRODUCTION_SCHEME : DESKTOP_STAGING_SCHEME;
}

/** The callback address of an environment, with no query: `<scheme>://auth/callback`. */
export function desktopCallbackFor(env: EnvName): string {
  return `${desktopSchemeFor(env)}://${DESKTOP_CALLBACK_PATH}`;
}

/** Every environment's callback address (for the refusal tests and the README table). */
export const ALL_DESKTOP_CALLBACKS: readonly string[] = [
  `${DESKTOP_PRODUCTION_SCHEME}://${DESKTOP_CALLBACK_PATH}`,
  `${DESKTOP_STAGING_SCHEME}://${DESKTOP_CALLBACK_PATH}`,
];

/**
 * Whether a callback address a request names may be used in `env`: absent (the installed Tauri
 * app sends none), or exactly this environment's address. Compared as the exact string: no
 * normalising, so no spelling (case, a trailing slash, a query, a fragment) slips through.
 */
export function desktopRedirectAllowed(env: EnvName, redirectUri: unknown): boolean {
  if (redirectUri === undefined) return true;
  return typeof redirectUri === "string" && redirectUri === desktopCallbackFor(env);
}

/** Whether a `code_challenge_method` may be used: absent (meaning S256) or exactly `S256`. */
export function challengeMethodAllowed(method: unknown): boolean {
  return method === undefined || method === DESKTOP_CHALLENGE_METHOD;
}

/**
 * The exchange's redirect rule. Every code is bound at the mint to the environment's callback
 * (`bound`; null only for a code minted before ACA-1201, which lives 60 seconds). An app that
 * names its callback (the Electron app always does) must name exactly that one, and this
 * environment's: an app of another environment (its own scheme) is refused. The installed Tauri
 * app names none, and keeps signing in.
 */
export function exchangeRedirectAllowed(
  env: EnvName,
  bound: string | null,
  presented: unknown,
): boolean {
  if (presented === undefined) return true;
  if (!desktopRedirectAllowed(env, presented)) return false;
  return bound === null || presented === bound;
}

/** The code and words of the app-window refusal on `/auth/*`. */
export const SIGN_IN_WITH_BROWSER_CODE = "SIGN_IN_WITH_BROWSER";
export const SIGN_IN_WITH_BROWSER_MESSAGE =
  "Sign in with your browser: the desktop app opens it for you.";

/** The Tauri webview's origins on Windows (http and https): a desktop window, not a web page. */
const DESKTOP_WEBVIEW_ORIGINS: readonly string[] = [
  "http://tauri.localhost",
  "https://tauri.localhost",
];

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** The scheme of an `Origin` value (`app:` for `app://console`), or null when it has none. */
function schemeOf(origin: string): string | null {
  const m = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(origin);
  return m ? `${(m[1] ?? "").toLowerCase()}:` : null;
}

/**
 * Whether an `Origin` header is a desktop app's window rather than a web page: a non-web scheme
 * that is not one of `trusted` (the trusted list holds our own app scheme, `academorix://`, for
 * the phone app's links), or the Tauri webview's Windows origin. `null` (a hidden origin) and an
 * absent header are not: Better Auth and the site guard judge those.
 */
export function isDesktopWindowOrigin(
  origin: string | null | undefined,
  trusted: readonly string[],
): boolean {
  const o = (origin ?? "").trim();
  if (o === "" || o === "null") return false;
  if (DESKTOP_WEBVIEW_ORIGINS.includes(o.toLowerCase())) return true;
  const scheme = schemeOf(o);
  if (scheme === null) return false;
  if (scheme === "http:" || scheme === "https:") return false;
  return !trusted.some((t) => schemeOf(t) === scheme);
}

/** Whether `/auth/*` refuses a request as coming from a desktop window (see the file comment). */
export function desktopWindowRefused(
  method: string | null | undefined,
  origin: string | null | undefined,
  trusted: readonly string[],
): boolean {
  if (SAFE_METHODS.has((method ?? "").toUpperCase())) return false;
  return isDesktopWindowOrigin(origin, trusted);
}

/** The answer `/auth/*` gives a desktop window: JSON in Better Auth's error shape. */
export function desktopWindowRefusalBody(): { code: string; message: string } {
  return { code: SIGN_IN_WITH_BROWSER_CODE, message: SIGN_IN_WITH_BROWSER_MESSAGE };
}

/** What a reading of the flag found: on, off, or unknown when the flag store was not read. */
export type DesktopSignInReading = boolean | "unknown";

/** Only an answer from the flag store is a reading; the catalogue's defaults are "unknown". */
export function desktopFlagReadingOf(answer: {
  on: boolean;
  source: string;
}): DesktopSignInReading {
  return answer.source === "store" ? answer.on : "unknown";
}
