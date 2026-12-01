/*
 * The consent page of the OAuth authorization server on the sign-in host (ACA-2714,
 * services/id/identity/src/modules/identity/actions/oauth): `/oauth/authorize?response_type=code&client_id=…`. An outside
 * assistant (Claude, ChatGPT, Cursor, Codex) opens it in the browser; the person signs in the
 * normal way, sees who asks, for which academy and what, and presses Allow or Cancel.
 *
 * The page never parses the request for trust: it hands the query string to the server exactly as
 * it came (`useOAuthConsent`), and the server answers what to show or where to send the browser.
 * These helpers only route the person through sign-in and back.
 */

/** The page's path on the sign-in host. */
export const OAUTH_AUTHORIZE_PATH = "/oauth/authorize";

/**
 * A post-sign-in destination that is this page with its request: the path, then a query of URL
 * characters only (no space, fragment or backslash), at most 4,000 long. The query is the
 * client's; the server checks every part of it again.
 */
export const OAUTH_AUTHORIZE_NEXT =
  /^\/oauth\/authorize\?[A-Za-z0-9\-._~%!$&'()*+,;=:@/?]{1,4000}$/;

/** The page's own address for a query string (`location.search`), for sign-in's `next`. */
export function oauthAuthorizePath(search: string): string | null {
  const q = search.startsWith("?") ? search.slice(1) : search;
  const path = `${OAUTH_AUTHORIZE_PATH}?${q}`;
  return q !== "" && OAUTH_AUTHORIZE_NEXT.test(path) ? path : null;
}

/** Where to send a signed-out person: sign-in, which comes back to this exact request. */
export function oauthSignInPath(search: string): string | null {
  const back = oauthAuthorizePath(search);
  return back ? `/sign-in?next=${encodeURIComponent(back)}` : null;
}

const KEY = "academorix-oauth-connect";

/**
 * Flags this tab as connecting an outside app: a family member or an athlete has no console role,
 * and the sign-in that follows must keep their session for this page instead of refusing it.
 * Presentation only: the server decides who may allow what.
 */
export function rememberOAuthConnect(): void {
  try {
    sessionStorage.setItem(KEY, "1");
  } catch {
    // storage unavailable: the `next` of the sign-in page still says it
  }
}

export function forgetOAuthConnect(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}

/** Whether a sign-in in this tab is on its way to the consent page (`next`, or the tab's flag). */
export function oauthConnectPending(search: string = currentSearch()): boolean {
  const next = new URLSearchParams(search).get("next");
  if (next && OAUTH_AUTHORIZE_NEXT.test(next)) return true;
  try {
    return sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function currentSearch(): string {
  return typeof window === "undefined" ? "" : window.location.search;
}

/** What the page shows, from the session and the server's answer. */
export type OAuthPageView =
  | "loading"
  | "sign_in"
  | "consent"
  | "closed"
  // ACA-2715: the academy wants another sign-in first (its provider, or simply again).
  | "sign_in_again"
  | "returning"
  | "invalid"
  | "unreachable"
  | "region"
  | "failed";

/** The refusal codes the page explains in its own words; anything else is "failed". */
export function oauthErrorView(
  code: string | null,
): Extract<OAuthPageView, "invalid" | "unreachable" | "region" | "failed"> {
  switch (code) {
    case "identity_oauth_invalid_client":
    case "identity_oauth_invalid_request":
    case "identity_oauth_redirect_mismatch":
    case "identity_oauth_browser_only":
      return "invalid";
    case "identity_oauth_client_unreachable":
      return "unreachable";
    case "identity_oauth_region_unknown":
      return "region";
    default:
      return "failed";
  }
}

/** The scopes kept on the screen, in the server's order: every offered one starts on. */
export function keptScopes(offered: readonly string[], off: ReadonlySet<string>): string[] {
  return offered.filter((s) => !off.has(s));
}

/**
 * Whether a redirect the server answered may be followed: an absolute URL of a scheme a browser
 * opens for an app (https, a loopback http, or an app's own scheme). The server built it from the
 * client's registered redirect; this only refuses what a browser must never be sent to.
 */
export function followableRedirect(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (["javascript:", "data:", "file:", "vbscript:", "blob:", "about:"].includes(u.protocol))
      return null;
    if (u.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname))
      return null;
    return u.toString();
  } catch {
    return null;
  }
}

/*
 * SSO-aware connections and step-up (ACA-2715). The server says whether Allow needs "Confirm it's
 * you" first and checks again on Allow (`identity_oauth_step_up_required`); these only decide when
 * the page asks before sending, so the person isn't refused for something the page already knew.
 */

/** Whether Allow asks "Confirm it's you" first, from the server's answer and the scopes kept. */
export function confirmBeforeAllow(
  stepUp: { needed: "never" | "writes" | "always" } | null,
  writeScopes: readonly string[],
  kept: readonly string[],
): boolean {
  if (!stepUp || stepUp.needed === "never") return false;
  return stepUp.needed === "always" || kept.some((s) => writeScopes.includes(s));
}

/** How long the connection lasts, as the screen says it: hours under two days, else days. */
export function oauthLifetime(view: { expiresInDays: number; expiresInHours: number }): {
  unit: "hours" | "days";
  count: number;
} {
  return view.expiresInHours > 0 && view.expiresInHours < 48
    ? { unit: "hours", count: view.expiresInHours }
    : { unit: "days", count: view.expiresInDays };
}

/**
 * Where the provider's sign-in starts, when the server's answer is one a browser may open: an
 * https address (an http one only on this computer, for local runs); anything else is null.
 */
export function ssoStartTarget(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol === "https:") return u.toString();
    return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)
      ? u.toString()
      : null;
  } catch {
    return null;
  }
}
