/*
 * "Connect an outside assistant" on the phone is the OAuth consent screen (ACA-2726). An outside
 * assistant (Claude, ChatGPT, Cursor, Codex) sends the person to the authorization server's
 * consent page, `https://auth.<apex>/oauth/authorize?response_type=code&client_id=…`. On a phone
 * with the app, that link opens the app (associated domains / verified app links; also
 * `academorix://oauth/authorize?…`), `+native-intent.tsx` hands the request to `/ai/connect` and
 * the sheet asks the server what to show (`useOAuthConsent`) and sends the press (`useOAuthDecision`).
 *
 * Nothing here decides trust. The request's query string goes to the server exactly as it came;
 * the server checks every part of it again and answers what to show, or where to send the person
 * back. These helpers only carry the request through routing, read the server's answers, and
 * refuse to open a redirect no app should be sent to. The pasted connector token is retired where
 * OAuth is on (`pastedTokenRetired` on the old consent answer).
 */

/** The authorization endpoint's path on the sign-in host (services/platform/identity/oauth/config.ts). */
export const OAUTH_AUTHORIZE_PATH = "/oauth/authorize";

/** The sheet's route; the request travels as one parameter so routing never re-encodes its parts. */
export const OAUTH_CONNECT_ROUTE = "/ai/connect";

/** A request query: URL characters only (no space, fragment or backslash), at most 4,000 long. */
const REQUEST_QUERY = /^[A-Za-z0-9\-._~%!$&'()*+,;=:@/?]{1,4000}$/;

/** The query string of an authorization request as the client built it, without its `?`; null when unfit. */
export function requestQueryOf(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const q = raw.startsWith("?") ? raw.slice(1) : raw;
  return q !== "" && REQUEST_QUERY.test(q) ? q : null;
}

/**
 * An incoming link to the authorization endpoint (the https universal link, as a full URL or a
 * path, or the app's own `academorix://oauth/authorize?…`) → the sheet's route with the request;
 * null for any other link. A link with no usable request still opens the sheet, which says the
 * link is not valid (never a silent drop).
 */
export function oauthConnectPathOf(link: string): string | null {
  const local = link.replace(/^https:\/\/[^/?#]*/i, "").replace(/^academorix:\/\//i, "/");
  const noFragment = local.split("#")[0] ?? "";
  const at = noFragment.indexOf("?");
  const pathname = at === -1 ? noFragment : noFragment.slice(0, at);
  const query = at === -1 ? "" : noFragment.slice(at + 1);
  if (!/^\/?oauth\/authorize\/?$/.test(pathname)) return null;
  const q = requestQueryOf(query);
  return q
    ? `${OAUTH_CONNECT_ROUTE}?request=${encodeURIComponent(q)}`
    : `${OAUTH_CONNECT_ROUTE}?request=`;
}

/** What the sheet shows for an OAuth request. */
export type OAuthSheetView =
  | "loading"
  | "consent"
  | "closed"
  | "returning"
  | "invalid"
  | "unreachable"
  | "region"
  | "failed";

/** The refusal codes the sheet explains in its own words; anything else is "failed". */
export function oauthErrorView(
  code: string | null | undefined,
): Extract<OAuthSheetView, "invalid" | "unreachable" | "region" | "failed"> {
  switch (code) {
    case "identity_oauth_invalid_client":
    case "identity_oauth_invalid_request":
    case "identity_oauth_redirect_mismatch":
    case "identity_oauth_browser_only":
    case "identity_not_available_from_this_page":
    case "identity_oauth_not_found":
      return "invalid";
    case "identity_oauth_client_unreachable":
      return "unreachable";
    case "identity_oauth_region_unknown":
      return "region";
    default:
      return "failed";
  }
}

/** The scopes kept on the sheet, in the server's order: every offered one starts on. */
export function keptScopes(offered: readonly string[], off: ReadonlySet<string>): string[] {
  return offered.filter((s) => !off.has(s));
}

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];
const NEVER_OPEN = ["javascript:", "data:", "file:", "vbscript:", "blob:", "about:", "content:"];

/**
 * Whether a redirect the server answered may be opened: an absolute URL of a scheme an app is sent
 * back to (https, a loopback http, or an app's own scheme). The server built it from the client's
 * registered redirect; this only refuses what the phone must never open.
 */
export function followableRedirect(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (NEVER_OPEN.includes(u.protocol)) return null;
    if (u.protocol === "http:" && !LOOPBACK.includes(u.hostname)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

// --- Connected apps -------------------------------------------------------------------------------

/** An OAuth grant as `GET /identity/oauth/grants` answers it (the fields the list shows). */
export interface OAuthGrantRow {
  id: string;
  client: { name: string; domain: string | null } | null;
  academy: { id: string; name: string | null };
  scopes: readonly string[];
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
}

/** A pasted-token grant as `GET /assistant/connectors/grants` answers it (until the last expires). */
export interface TokenGrantRow {
  id: string;
  clientName: string;
  scopes: readonly string[];
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
}

/** One row of Connected apps: how the app is connected decides which revoke it takes. */
export interface ConnectedApp {
  kind: "oauth" | "token";
  id: string;
  /** The app's name, or null when the server no longer knows the client (the sheet says "This app"). */
  name: string | null;
  /** The address it returns to (OAuth only; null for an app on the device). */
  domain: string | null;
  /** The academy it acts in (OAuth grants are listed across the person's academies). */
  academy: string | null;
  scopes: readonly string[];
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
}

/** OAuth grants and pasted-token grants together, newest first (ties keep OAuth first). */
export function connectedApps(
  oauth: readonly OAuthGrantRow[],
  tokens: readonly TokenGrantRow[],
): ConnectedApp[] {
  const rows: ConnectedApp[] = [
    ...oauth.map((g): ConnectedApp => ({
      kind: "oauth",
      id: g.id,
      name: g.client?.name ?? null,
      domain: g.client?.domain ?? null,
      academy: g.academy.name,
      scopes: g.scopes,
      createdAt: g.createdAt,
      expiresAt: g.expiresAt,
      lastUsedAt: g.lastUsedAt,
    })),
    ...tokens.map((g): ConnectedApp => ({
      kind: "token",
      id: g.id,
      name: g.clientName,
      domain: null,
      academy: null,
      scopes: g.scopes,
      createdAt: g.createdAt,
      expiresAt: g.expiresAt,
      lastUsedAt: g.lastUsedAt,
    })),
  ];
  return rows
    .map((r, i) => ({ r, i, t: Date.parse(r.createdAt) || 0 }))
    .sort((a, b) => b.t - a.t || a.i - b.i)
    .map((x) => x.r);
}

/** The message key of each scope the server knows; null for one the app has no words for yet. */
export function scopeLabelKey(
  scope: string,
):
  | "mobile.ai.connectors.scope.billing.read"
  | "mobile.ai.connectors.scope.bookings.with_confirmation"
  | null {
  if (scope === "billing.read") return "mobile.ai.connectors.scope.billing.read";
  if (scope === "bookings.with_confirmation")
    return "mobile.ai.connectors.scope.bookings.with_confirmation";
  return null;
}
