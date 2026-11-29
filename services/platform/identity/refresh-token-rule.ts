import { createHash, randomBytes } from "node:crypto";

/*
 * Session tokens hardened (ACA-2783): the pure rules. No I/O, so every rule is unit-tested without
 * Encore (refresh-token-rule.test.ts). The store and endpoints are refresh-tokens.ts; the idle gate
 * every credential passes is session-idle.ts.
 *
 * What changes for a bearer client (the phone app; the Electron desktop app in its wave after w0d,
 * ACA-2854, per the CTO's 29 Nov ruling; the frozen Tauri console stays on its session token):
 *   - after a sign-in the app trades its Better Auth session token for a PAIR (POST
 *     /identity/tokens/start): an access JWT that lives ten minutes and a refresh token;
 *   - from then on the session is "refresh-bound": its session token is refused everywhere (the
 *     authHandler, as a bearer or as a cookie, and every /auth/* route), so a copy of it taken
 *     earlier is worth nothing; /auth/* routes take the access JWT instead (api.ts translates it);
 *   - each refresh token is single use: POST /identity/tokens/refresh spends it and answers a new
 *     pair. Presenting a spent one again (whoever does it: the thief or the app) ends the whole
 *     family AND its session, records `session.refresh_reused` and sends the new-sign-in email;
 *   - a family unused for longer than its idle window ends (members: 14 days on the phone, 24 hours
 *     on the web and in the desktop app, never longer than the strictest academy session lifetime);
 *   - every way a session ends (sign out, sign out everywhere, a password change, a recovery, an
 *     erase) ends its families too (migration 44's trigger).
 * An app version that only knows the session token never calls /tokens/start: its session stays
 * unbound and keeps working exactly as before, until it ends; then it is asked to sign in.
 *
 * Threat model (stated before the code, HIGH):
 *   T1  a refresh token copied off the device (a backup, malware, a log): single use, and the first
 *       reuse by either holder ends the family and the session, with a security event and an email;
 *       the thief's access JWT then dies within LIVE_FAMILY_CACHE_MS, not at its ten-minute expiry;
 *   T2  a stolen access JWT: ten minutes; it can't mint another (/auth/token is refused for a bound
 *       session and for every translated request), can't refresh, and dies with its family;
 *   T3  a copy of a bound session's session token (from before the exchange): refused as a bearer,
 *       as a cookie (its signed value is a valid cookie) and on every /auth/* route, where the gate
 *       judges the session Better Auth itself resolves from the request (session-idle.ts), never a
 *       re-parse of the headers, so no cookie or bearer shape reads differently there;
 *   T4  a browser cookie session, a support (impersonation) session, a realm-host session or an API
 *       key turning itself into a 14-day family: /tokens/start takes only a bearer session that our
 *       app marked as its own (`session.client`), never a support or realm session;
 *   T5  two refreshes racing with the same token: the family row is locked and the token is spent
 *       by a conditional update; the loser is a reuse and ends the family (fail closed). The client
 *       keeps one refresh in flight;
 *   T6  an idle device picked up weeks later: the family's idle window, the session's absolute life
 *       and the academy's strictest session lifetime all end it, judged at the refresh;
 *   T7  an oracle: every refresh refusal is one value-free answer (`identity_session_ended`) whether
 *       the token is unknown, expired, idle, spent or its family ended; the token is looked up by
 *       its SHA-256 only (never stored in the clear, never logged);
 *   T8  tenant: nothing about a tenant is read from the client; the JWT's academy is the session's
 *       (`activeTenantId`), re-checked against a live membership on every request (auth.ts);
 *   T9  a translated /auth/* request: only a valid access JWT of a live family is translated; the
 *       session token never goes back to the client (`set-auth-token` and the session cookie are
 *       stripped); a session Better Auth re-issues (a factor turned on) carries the family only
 *       when it is the same person's and was made during that request;
 *   T10 an attacker holding a stolen refresh token ends the family on purpose (signs the person
 *       out): accepted, it is the price of detection.
 * Out of model: a compromised device that reads the refresh token as it is written (device-key
 * binding, DPoP-style, is the CTO's call and is not in this piece), a hostile database
 * administrator, and Oversight mobile (no real sign-in yet, ACA-1325: a realm session can't start).
 */

/** The access JWT's life (Better Auth's jwt plugin `expirationTime`, better-auth.ts). */
export const ACCESS_TOKEN_SECONDS = 10 * 60;
export const ACCESS_TOKEN_EXPIRATION = "10m";

/** How long the authHandler trusts "this family is live" for a rotated JWT (auth.ts). */
export const LIVE_FAMILY_CACHE_MS = 30_000;

/** A refresh token: `amr_` and 43 base64url characters (32 random bytes). */
export const REFRESH_TOKEN_PREFIX = "amr_";
const REFRESH_TOKEN = /^amr_[A-Za-z0-9_-]{43}$/;

export const isRefreshTokenShaped = (v: unknown): v is string =>
  typeof v === "string" && REFRESH_TOKEN.test(v);

export const newRefreshToken = (): string =>
  `${REFRESH_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;

/** What the table keeps: the SHA-256 of the token, base64url. Never the token. */
export const hashRefreshToken = (token: string): string =>
  createHash("sha256").update(token).digest("base64url");

/** Which of our clients a session is: the row's `client` (sign-in-alert.ts, desktop-sign-in.ts). */
export type SessionClient = "web" | "mobile" | "desktop";

export const sessionClientOf = (client: string | null | undefined): SessionClient =>
  client === "mobile" ? "mobile" : client === "desktop" ? "desktop" : "web";

/** The clients a refresh family is for (a browser keeps its HttpOnly cookie). */
export const BEARER_CLIENTS: readonly SessionClient[] = ["mobile", "desktop"];

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * A member's idle window by client (the issue's defaults): the phone 14 days, the web 24 hours. The
 * desktop app is the console in a window, so it keeps the web's 24 hours.
 */
export const MEMBER_IDLE_MS: Readonly<Record<SessionClient, number>> = {
  web: DAY_MS,
  mobile: 14 * DAY_MS,
  desktop: DAY_MS,
};

/**
 * The idle window of a member's session: the client's default, never longer than the strictest
 * session lifetime of the member's academies (`security.session.maxAgeHours`, a stricter-only key):
 * an academy that ends its sessions after eight hours never lets one sit idle for longer.
 */
export function memberIdleLimitMs(client: SessionClient, academyMaxAgeHours: number): number {
  const cap =
    Number.isFinite(academyMaxAgeHours) && academyMaxAgeHours > 0
      ? academyMaxAgeHours * HOUR_MS
      : Number.POSITIVE_INFINITY;
  return Math.min(MEMBER_IDLE_MS[client], cap);
}

/**
 * Operators keep their own policy (operator-session-rule.ts: 30 minutes idle, 12 hours absolute, the
 * platform settings `support.operator.*`), and officials their authority's (realm-policy.ts,
 * `judgeRealmSession`). Named here so the realm table is in one place; the tests pin both.
 */
export const OPERATOR_IDLE_MINUTES = 30;
export const OPERATOR_ABSOLUTE_HOURS = 12;

/** The facts the member idle rule reads from a session row. */
export interface SessionIdleFacts {
  client: string | null;
  lastActiveAt: string | Date | null;
  /** A realm-host session follows its realm's policy instead (realm-policy.ts). */
  realmKind: string | null;
  /** A support session ends with its grant (spec 046), never by this rule. */
  impersonationId: string | null;
}

export type SessionIdleVerdict = "ok" | "idle" | "not_judged";

const ms = (v: string | Date | null): number => (v === null ? Number.NaN : new Date(v).getTime());

/**
 * Pure: whether a member's session sat idle past `limitMs` at `now`. A realm-host or support session
 * is not judged here; a session with no recorded activity (from before this shipped) is not idle,
 * it starts being counted from its next request.
 */
export function sessionIdleVerdict(
  s: SessionIdleFacts,
  limitMs: number,
  now: number,
): SessionIdleVerdict {
  if (s.realmKind || s.impersonationId) return "not_judged";
  const last = ms(s.lastActiveAt);
  if (!Number.isFinite(last)) return "ok";
  return now - last > limitMs ? "idle" : "ok";
}

/** Why /tokens/start refuses (one value-free answer to the client; the word goes to the log). */
export type RefreshStartRefusal =
  | "not_bearer"
  | "support_session"
  | "realm_session"
  | "not_app_session"
  | "already_bound";

export interface RefreshStartFacts {
  /** AuthData.method: only `bearer` (the session token itself) may start a family. */
  method: string;
  impersonated: boolean;
  realmKind: string | null;
  /** The session row's `client`. */
  client: string | null;
  refreshBound: boolean;
}

/** Pure: whether this session may trade its session token for a refresh family. */
export function refreshStartRefusal(f: RefreshStartFacts): RefreshStartRefusal | null {
  if (f.method !== "bearer") return "not_bearer";
  if (f.impersonated) return "support_session";
  if (f.realmKind) return "realm_session";
  if (!BEARER_CLIENTS.includes(sessionClientOf(f.client))) return "not_app_session";
  if (f.refreshBound) return "already_bound";
  return null;
}

/** The facts a refresh is judged on: the presented token's row, its family and its session. */
export interface RefreshFacts {
  /** When the presented token was spent; null = unspent. */
  usedAt: number | null;
  tokenExpiresAt: number;
  familyEndedAt: number | null;
  familyLastUsedAt: number;
  /** The family's idle window (memberIdleLimitMs). */
  idleLimitMs: number;
  /** The session is gone, expired, or past the academy's lifetime. */
  sessionLive: boolean;
}

export type RefreshVerdict =
  /** Spend it and answer a new pair. */
  | { kind: "rotate" }
  /** A spent token presented again: end the family and its session, record, email. */
  | { kind: "reuse" }
  /** The family is over (or now ends): refuse; `end` says whether to end it now and why. */
  | { kind: "refuse"; end: "idle" | "expired" | "session_ended" | null };

/**
 * Pure: what a refresh does at `now`. Reuse is judged first: a spent token is a reuse even when the
 * family already ended (the answer is the same refusal, and ending an ended family is a no-op), so
 * a thief learns nothing from the order.
 */
export function refreshVerdict(f: RefreshFacts, now: number): RefreshVerdict {
  if (f.usedAt !== null) return f.familyEndedAt === null ? { kind: "reuse" } : refusal(null);
  if (f.familyEndedAt !== null) return refusal(null);
  if (!f.sessionLive) return refusal("session_ended");
  if (now >= f.tokenExpiresAt) return refusal("expired");
  if (now - f.familyLastUsedAt > f.idleLimitMs) return refusal("idle");
  return { kind: "rotate" };
}

const refusal = (end: "idle" | "expired" | "session_ended" | null): RefreshVerdict => ({
  kind: "refuse",
  end,
});

/**
 * When a new refresh token stops working: one idle window from now, never after its session's own
 * expiry (Better Auth's `expiresAt`).
 */
export function refreshExpiry(now: number, idleLimitMs: number, sessionExpiresAt: number): number {
  return Math.min(now + idleLimitMs, sessionExpiresAt);
}

/** Better Auth's path of the JWT mint: never open to a bound session or a translated request. */
export const TOKEN_MINT_PATH = "/token";

/** The Better Auth path of a request to the /auth/* mount (`/auth/token?x` → `/token`). */
export function authRoutePath(url: string | undefined): string {
  const path = (url ?? "").split("?")[0] ?? "";
  return path.startsWith("/auth/") ? path.slice("/auth".length) : path;
}

/** A JWT's shape (three base64url parts): the mount tries it as a family's access JWT first (api.ts). */
export const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/**
 * The idempotency key of the new-sign-in email sent after a reuse (refresh-token-store.ts): one per
 * family and generation. Never the sign-in alert's own key (`<device hash>:<session id>`,
 * sign-in-alert.ts): the mailer derives the provider's idempotency key from it and the provider
 * drops a repeated key for 24 hours, so sharing it would swallow the reuse email whenever the
 * session's new-device email went out that day (ACA-2783 verify D4).
 */
export const reuseAlertDedupe = (familyId: string, generation: number): string =>
  `reuse:${familyId}:${generation}`;

/** Whether a response cookie is one of the session's own (stripped from a translated answer). */
export function isSessionCookie(setCookie: string): boolean {
  const name = setCookie.split("=")[0]?.trim() ?? "";
  return /session_token$|session_data$|dont_remember$/.test(name);
}
