import type { AcademorixMessageKey } from "../types/message.type";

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

/** The authorization endpoint's path on the sign-in host (services/id/identity/src/modules/identity/actions/oauth/config.ts). */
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

/** The chat channels a person links to the Assistant (ACA-2755); the morning brief is not a link. */
export type ChatChannel = "whatsapp" | "telegram" | "email" | "apple";

/** Every chat channel, in the order the server answers them (and Connected apps lists them). */
export const CHAT_CHANNELS: readonly ChatChannel[] = ["whatsapp", "telegram", "email", "apple"];

/**
 * A channel as `GET /assistant/ai/channel-consents` answers it (the fields the list shows): the
 * person's switch, whether a live link exists (null for the morning brief) and its hint (•••4567).
 */
export interface ChannelConsentRow {
  channel: string;
  on: boolean;
  linked: boolean | null;
  linkHint: string | null;
}

/** A linked chat channel in Connected apps: Unlink revokes its links and withdraws its yes. */
export interface ConnectedChannel {
  kind: "channel";
  channel: ChatChannel;
  /** The link's hint as the server keeps it (never the full number or address); null if none. */
  hint: string | null;
  /** The person's own switch: the Assistant answers on this channel. */
  on: boolean;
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

/** A row of Connected apps: an app (OAuth or a pasted code) or a linked chat channel. */
export type ConnectedItem = ConnectedApp | ConnectedChannel;

/**
 * The linked chat channels, in the server's channel order: only a live link (`linked: true`) is
 * listed, never the morning brief and never a channel this app has no words for. Each is one row
 * however many links the server holds (Unlink takes them all).
 */
export function connectedChannels(rows: readonly ChannelConsentRow[]): ConnectedChannel[] {
  const out: ConnectedChannel[] = [];
  for (const c of CHAT_CHANNELS) {
    const row = rows.find((r) => r.channel === c && r.linked === true);
    if (row) out.push({ kind: "channel", channel: c, hint: row.linkHint, on: row.on });
  }
  return out;
}

/**
 * Connected apps' one list (ACA-2726): the apps connected with OAuth and the ones still connected
 * with a pasted code, newest first (ties keep OAuth first), then the linked chat channels in the
 * server's order (a link carries no date on the wire). Each row's kind decides which revoke it
 * takes: an OAuth grant, a connector grant, or the channel's unlink (ACA-2755).
 */
export function connectedApps(
  oauth: readonly OAuthGrantRow[],
  tokens: readonly TokenGrantRow[],
): ConnectedApp[];
export function connectedApps(
  oauth: readonly OAuthGrantRow[],
  tokens: readonly TokenGrantRow[],
  channels: readonly ChannelConsentRow[],
): ConnectedItem[];
export function connectedApps(
  oauth: readonly OAuthGrantRow[],
  tokens: readonly TokenGrantRow[],
  channels: readonly ChannelConsentRow[] = [],
): ConnectedItem[] {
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
  const apps = rows
    .map((r, i) => ({ r, i, t: Date.parse(r.createdAt) || 0 }))
    .sort((a, b) => b.t - a.t || a.i - b.i)
    .map((x) => x.r);
  return [...apps, ...connectedChannels(channels)];
}

/** The words for each chat channel's name. */
const CHANNEL_LABEL: Readonly<Record<ChatChannel, AcademorixMessageKey>> = {
  whatsapp: "mobile.ai.connectors.channel.whatsapp",
  telegram: "mobile.ai.connectors.channel.telegram",
  email: "mobile.ai.connectors.channel.email",
  apple: "mobile.ai.connectors.channel.apple",
};

export const channelLabelKey = (c: ChatChannel): AcademorixMessageKey => CHANNEL_LABEL[c];

/**
 * The words for each scope the server knows: the two v1 scopes a guardian's earlier grant may still
 * hold, and the area scopes (ACA-2716) every OAuth grant and new grant holds, with the same words
 * the web consent page uses.
 */
const SCOPE_LABEL: Readonly<Record<string, AcademorixMessageKey>> = {
  "billing.read": "mobile.ai.connectors.scope.billing.read",
  "bookings.with_confirmation": "mobile.ai.connectors.scope.bookings.with_confirmation",
  "family.read": "auth.oauth.scope.familyRead",
  "family.book": "auth.oauth.scope.familyBook",
  "schedule.read": "auth.oauth.scope.scheduleRead",
  "attendance.write": "auth.oauth.scope.attendanceWrite",
  "people.read": "auth.oauth.scope.peopleRead",
  "finance.read": "auth.oauth.scope.financeRead",
  "finance.remind": "auth.oauth.scope.financeRemind",
  "reports.read": "auth.oauth.scope.reportsRead",
  "drafts.write": "auth.oauth.scope.draftsWrite",
  "help.read": "auth.oauth.scope.helpRead",
};

/** The message key of each scope the server knows; null for one the app has no words for yet. */
export function scopeLabelKey(scope: string): AcademorixMessageKey | null {
  return Object.hasOwn(SCOPE_LABEL, scope) ? (SCOPE_LABEL[scope] ?? null) : null;
}
