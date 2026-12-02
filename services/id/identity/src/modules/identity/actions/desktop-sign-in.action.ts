import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { fromPublicId, toPublicId } from "@academorix/db";
import { workspaceSlugProblem } from "@academorix/domain";
import { appMeta, currentRequest } from "encore.dev";
import { api, type APIError } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { config, support, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { caller } from "#lib/authz";
import { envConfig } from "#lib/env-config";
import { coded, guard } from "#lib/errors";
import { hit, hitIp, type RateLimitRule } from "#lib/rate-limit";
import { STEP_UP_REQUIRED } from "#lib/step-up";
import { recordAudit } from "../functions/audit-publish.function";
import { authDataFor } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { signupAttempts } from "../../../infra/cache";
import { cleanHost } from "./custom-host-sign-in.action";
import { db } from "../../../infra/database";
import {
  challengeMethodAllowed,
  DESKTOP_SIGN_IN_FLAG,
  desktopBodyTypeAllowed,
  desktopCallbackFor,
  desktopFlagReadingOf,
  desktopRedirectAllowed,
  type DesktopSignInReading,
  exchangeRedirectAllowed,
} from "./desktop-sign-in-rule";
import { activeMembershipsOf, membershipOf } from "../services/membership-store.service";
import { runDerivedSessionCreate } from "./org-sso-sign-in";
import { asSecondFactor } from "../functions/second-factor.function";
import { isLocal } from "../services/secrets.service";
import { sessionMaxAgeHoursFor } from "../../security/services/security-settings.service";
import {
  DESKTOP_APP_LABEL,
  deviceLabel,
  MOBILE_APP_LABEL,
  sendSignInAlert,
} from "../../sign_in/services/sign-in-alert.service";
import { sessionIdOf } from "./session-ref";

/*
 * Sign-in for the desktop app through the system browser (backlog 3D.4, ADR 0013).
 *
 * The app's window is not a web origin: a passkey fails in it, and a provider's page or an
 * emailed link finishes in the browser. So the app signs in there and gets a session of its own:
 *
 *   1. the app makes a `state` and a PKCE verifier (kept in its memory) and opens the console's
 *      `/desktop/authorize?state=…&code_challenge=…&code_challenge_method=S256` in the browser;
 *   2. the person signs in there the normal way and presses Continue; the page calls
 *      `POST /identity/desktop/authorize` with the browser's cookie session and gets a one-time
 *      code (60 s, single use; only hashes of the code and the state are stored), then opens
 *      this environment's callback: `academorix://auth/callback?code=…&state=…` in production,
 *      `academorix-staging://auth/callback?…` in staging (ACA-2854, `desktop-sign-in-rule.ts`);
 *   3. the app checks the state and calls `POST /identity/desktop/exchange` with the code, the
 *      verifier, the state and its callback address, and gets a session token of its own for the
 *      OS keychain.
 *
 * ACA-2854 (the Electron app's server half): PKCE is S256 only (`codeChallengeMethod`, when sent,
 * must be `S256`); the callback address is fixed per environment, every code is bound to it and
 * the answer names it, and an app that names its callback at the exchange must name that one
 * (another environment's scheme is refused at both ends); both routes take a JSON body only (any
 * other `Content-Type` is refused by the handler, auth-read rule); and both sit behind the
 * platform flag `identity.desktopBrowserSignIn` (a kill switch, read per request, OFF in
 * production until signing (ACA-761) and the cutover): off or unreadable, they answer
 * `not_found` as if they did not exist, before anything else. Ending the app's session
 * (`/identity/desktop/sign-out`) never waits for the flag. A desktop window that posts to
 * `/auth/*` itself is told to sign in with the browser (`desktop-window-guard.ts`), never "wrong
 * password". The threat model is in README.md "Desktop sign-in".
 *
 * The callback link can be claimed by any program on the computer, so it carries a code, never a
 * token, and the code is useless without the verifier and the state that never left the app.
 *
 * Who may mint is decided from the SESSION ROW, never from how the request carries its
 * credential (a bearer client holds its session's signed cookie value too, so "it came as a
 * cookie" proves nothing): the minting session, and every session it descends from, must be a
 * browser sign-in. A session of the desktop app or of the phone app (`session.client`, the
 * app's user agent, or no user agent at all), and a console session handed over from a phone,
 * cannot mint. Operators are refused: they use the ops site in a browser. The request's
 * `Origin` must be a console host.
 *
 * The sign-in must be recent: within 24 hours and within the academy's own session lifetime,
 * both counted from when the browser actually signed in (the oldest session of its chain).
 * Where the account has two-step verification, the session must ALSO have proved a second
 * factor within that time; a step-up never makes an old sign-in recent.
 *
 * The desktop session is an ordinary session row created by Better Auth (so its hooks run: a
 * deleted account is refused, the sign-in is recorded), with the same expiry and refresh as the
 * mobile app's, marked `client = 'desktop'`. It is NOT a child of the browser's session: signing
 * out of the browser leaves the app signed in, like a phone. But it is not a new sign-in either:
 * its `createdAt` is the browser sign-in's, so an academy's `security.session.maxAgeHours` ends
 * it when it would have ended the browser's. It carries the browser session's custom domain, if
 * any, and ends when the academy removes that domain. It is listed with the member's other
 * sessions, ended by `POST /identity/desktop/sign-out`, by "sign out everywhere", by a password
 * reset and by account deletion. The member always gets the new-sign-in email. The academy is
 * the one active in the browser when Continue was pressed (from AuthData, never from the
 * request), kept only while the member still belongs to it.
 *
 * Record: with an active academy, `desktop_session.created` / `.revoked` in that academy's audit
 * log with the person as actor. Always (academy or not): a `sign_in_events` row labelled
 * "Academorix desktop app" (the member's own sign-in history, and each of their academies'
 * sign-ins list).
 *
 * Nothing here logs a code, a challenge, a verifier, a state or a token. No Idempotency-Key:
 * authorize mints a fresh short-lived code each call and exchange is single use by construction,
 * so a replay must fail, not return the earlier token.
 */

/** How long a code can be exchanged. */
export const DESKTOP_CODE_TTL_MS = 60_000;

/**
 * How recent the browser's sign-in must be to sign the app in, at most (Better Auth's own
 * "fresh session" age). An academy's shorter session lifetime shortens it further.
 */
export const DESKTOP_FRESH_MS = 24 * 60 * 60_000;

/** The window for an account whose strictest academy lifetime is `capHours`. */
export const desktopFreshMs = (capHours: number) =>
  Math.min(DESKTOP_FRESH_MS, Math.max(0, capHours) * 3_600_000);

/** Per signed-in member: far more than a person pressing Continue. */
export const DESKTOP_AUTHORIZE_LIMIT = {
  bucket: "desktop-authorize-user",
  max: 10,
  windowMs: 60_000,
} as const satisfies RateLimitRule;

/** Per network: a code is 256 random bits and single use; this blunts guessing noise. */
export const DESKTOP_EXCHANGE_LIMIT = {
  bucket: "desktop-exchange-ip",
  max: 30,
  windowMs: 60_000,
} as const satisfies RateLimitRule;

/** A successful flag read is reused for this long, so a sign-in is not one config call per request. */
const FLAG_CACHE_MS = 5_000;
let flagCache: { on: boolean; at: number } | null = null;

/** Forgets the cached reading (tests). */
export function resetDesktopSignInFlagCache(): void {
  flagCache = null;
}

/**
 * Whether desktop sign-in is switched on (platform flag `identity.desktopBrowserSignIn`): only an
 * answer from the flag store is a reading, and only that is cached; anything else is "unknown".
 */
export async function readDesktopSignInFlag(): Promise<DesktopSignInReading> {
  if (flagCache && Date.now() - flagCache.at < FLAG_CACHE_MS) return flagCache.on;
  try {
    const reading = desktopFlagReadingOf(
      await config.platformCapabilityFlag({ key: DESKTOP_SIGN_IN_FLAG }),
    );
    if (reading === "unknown") {
      warn("desktop sign-in: the flag store answered with its defaults; the routes stay dark");
      return reading;
    }
    flagCache = { on: reading, at: Date.now() };
    return reading;
  } catch (e) {
    warn("desktop sign-in: flag unreadable; the routes stay dark", {
      error: e instanceof Error ? e.message : String(e),
    });
    return "unknown";
  }
}

/** Where the flag is read; a test turns the switch off in its own process by replacing `read`. */
export const desktopSignInGate: { read: () => Promise<DesktopSignInReading> } = {
  read: readDesktopSignInFlag,
};

/** Off or unreadable, the mint and the exchange answer as if they did not exist (value-free). */
async function requireDesktopSignIn(): Promise<void> {
  if ((await desktopSignInGate.read()) !== true)
    throw coded.notFound("identity_not_found", "not found");
}

/** The marker the app's webview puts in its user agent (`src-tauri/src/shell.rs`). */
const DESKTOP_UA = /AcademorixDesktop\//;
/** What a desktop session is recorded with when the request carries no marker. */
export const DESKTOP_USER_AGENT = "AcademorixDesktop/0";

/** RFC 7636 S256 challenge: base64url(SHA-256(verifier)), always 43 characters. */
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
/** RFC 7636 code verifier: 43–128 unreserved characters. */
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
/** The app's state: 16–64 base64url characters. */
const STATE = /^[A-Za-z0-9_-]{16,64}$/;
/** A code: 32 random bytes, base64url. */
const CODE = /^[A-Za-z0-9_-]{43}$/;

const sha256 = (s: string) => createHash("sha256").update(s).digest();
/** What is stored for a code or a state: its SHA-256, never the value. */
export const desktopHash = (s: string) => sha256(s).toString("base64url");

/** Equality of two strings without a data-dependent early exit (both are hashed first). */
function sameSecret(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b));
}

/** Whether `verifier` is the PKCE (S256) pre-image of `challenge`, in constant time. */
export function desktopVerifierMatches(verifier: string, challenge: string): boolean {
  if (!VERIFIER.test(verifier) || !CHALLENGE.test(challenge)) return false;
  return sameSecret(desktopHash(verifier), challenge);
}

/** The user agent the session is recorded with: the app's own when it names itself. */
export function desktopUserAgent(header: string | string[] | undefined): string {
  const ua = (Array.isArray(header) ? header[0] : header) ?? "";
  return DESKTOP_UA.test(ua) ? ua.slice(0, 512) : DESKTOP_USER_AGENT;
}

function requestUserAgent(): string {
  const req = currentRequest();
  return desktopUserAgent(req && req.type === "api-call" ? req.headers["user-agent"] : undefined);
}

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "root";

/** The audit entry for a desktop session (ids only; an academy's log needs an academy). */
async function audit(a: AuthData, action: "created" | "revoked", sessionId: string) {
  if (!a.tenantID) return;
  await recordAudit(a, a.tenantID, {
    action: action === "created" ? "desktop_session.created" : "desktop_session.revoked",
    scopePath: rootOf(a),
    target: { type: "desktop_session", id: sessionId, label: "Academorix desktop app" },
    dedupeKey: `desktop_session.${action}:${sessionId}`,
  });
}

/** Console dev / preview servers of a local backend (better-auth.ts LOCAL_ORIGINS). */
const LOCAL_CONSOLES = ["http://localhost:3200", "http://localhost:4200", "http://localhost:4201"];

/** What decides a console origin: the environment's console, its base domain, and the lookups. */
export interface DesktopOriginRules {
  consoleUrl: string;
  /** Production's base domain (the session cookie's); "" where there are no workspace hosts. */
  apex: string;
  local: boolean;
  /** The academy a verified custom domain belongs to, or null. */
  customHostTenant(host: string): Promise<string | null>;
  /** The workspace addresses (slugs) of the academies the caller belongs to. */
  memberSlugs(): Promise<readonly string[]>;
}

/**
 * Whether `origin` (the request's `Origin` header) is a console page that may ask for a code:
 * this environment's console (`app.` in production, the staging console), the workspace host
 * (`<slug>.<apex>`) of an academy the caller belongs to (never a reserved label such as `www`,
 * `auth`, `ops`, `api`, and never another academy's address), or a verified custom domain of
 * the caller's active academy. The apex, the landing and every other site are refused; so is
 * anything a lookup could not confirm. Exported for tests.
 */
export async function desktopOriginAllowedBy(
  rules: DesktopOriginRules,
  origin: string | undefined,
  tenantID: string | null,
): Promise<boolean> {
  let u: URL;
  try {
    u = new URL(origin ?? "");
  } catch {
    return false;
  }
  if (u.origin !== origin) return false;
  if (u.origin === new URL(rules.consoleUrl).origin) return true;
  if (rules.local && LOCAL_CONSOLES.includes(u.origin)) return true;
  if (u.protocol !== "https:" || u.port) return false;
  const host = u.hostname.toLowerCase();
  const apex = rules.apex;
  if (apex && (host === apex || host.endsWith(`.${apex}`))) {
    const label = host === apex ? "" : host.slice(0, -(apex.length + 1));
    if (label === "" || label.includes(".") || workspaceSlugProblem(label) !== null) return false;
    // A well-formed address is not enough: it must be one of the caller's own academies'.
    return (await rules.memberSlugs().catch(() => [] as string[])).includes(label);
  }
  const custom = cleanHost(host);
  if (!custom || !tenantID) return false;
  return (await rules.customHostTenant(custom).catch(() => null)) === tenantID;
}

const desktopOriginAllowed = (
  origin: string | undefined,
  a: Pick<AuthData, "userID" | "tenantID">,
) => {
  const env = envConfig();
  return desktopOriginAllowedBy(
    {
      consoleUrl: env.consoleUrl,
      apex: env.sessionCookieDomain,
      local: isLocal(),
      customHostTenant: async (host) => (await tenancy.customHostTenant({ host })).tenantId,
      memberSlugs: async () => {
        const ids = (await activeMembershipsOf(a.userID)).map((m) => m.tenantId);
        return (await tenancy.tenantSummaries({ ids })).tenants.map((t) => t.slug);
      },
    },
    origin,
    a.tenantID,
  );
};

/**
 * The two things the exchange and the mint ask of other parts, behind one object so tests can
 * stand in for them (the roster is the support service's; the mail is the notifications
 * service's). Production code never assigns to it.
 */
export const desktopSignInDeps = {
  /** Whether the user is on the operator roster, asked directly: an error is an error. */
  isOperator: async (userID: string): Promise<boolean> =>
    (await support.isOperator({ userId: userID })).operator,
  /** The new-sign-in mail for the app's session. */
  alert: sendSignInAlert,
};

/**
 * Operators use the ops site in a browser: the app never holds an operator's session. Asked of
 * the roster directly (not the authHandler's cached flag, which reads "not an operator" when
 * the roster can't be reached): if the roster does not answer, the answer is no.
 */
async function refuseOperator(userID: string, refusal: () => APIError): Promise<void> {
  let operator: boolean;
  try {
    operator = await desktopSignInDeps.isOperator(userID);
  } catch {
    throw refusal();
  }
  if (operator) throw refusal();
}

function requestOrigin(): string | undefined {
  const req = currentRequest();
  const h = req && req.type === "api-call" ? req.headers["origin"] : undefined;
  return Array.isArray(h) ? h[0] : h;
}

/** The request's `Content-Type` as sent (every value), or undefined when it names none. */
function requestContentType(): string | readonly string[] | undefined {
  const req = currentRequest();
  return req && req.type === "api-call" ? req.headers["content-type"] : undefined;
}

interface ChainRow {
  id: string;
  parentSessionId: string | null;
  userAgent: string | null;
  client: string | null;
  createdAt: Date;
  customHost: string | null;
  impersonationId: string | null;
  secondFactor: string | null;
  secondFactorAt: Date | null;
  depth: number;
}

/** The session and the sessions it descends from (a custom-domain or handed-over session has a parent). */
async function sessionChain(sessionId: string, userUuid: string): Promise<ChainRow[]> {
  const rows: ChainRow[] = [];
  for await (const r of db.query<ChainRow>`
    WITH RECURSIVE chain AS (
      SELECT s.id, s."parentSessionId", s."userAgent", s."client", s."createdAt", s."customHost",
             s."impersonationId", s."secondFactor", s."secondFactorAt", 0 AS depth
      FROM "session" s
      WHERE s.id = ${sessionId} AND s."userId" = ${userUuid} AND s."expiresAt" > now()
      UNION ALL
      SELECT p.id, p."parentSessionId", p."userAgent", p."client", p."createdAt", p."customHost",
             p."impersonationId", p."secondFactor", p."secondFactorAt", c.depth + 1
      FROM "session" p JOIN chain c ON p.id = c."parentSessionId"
      WHERE p."userId" = ${userUuid} AND p."expiresAt" > now() AND c.depth < 4
    )
    SELECT * FROM chain ORDER BY depth`)
    rows.push(r);
  return rows;
}

/**
 * Whether a session chain is a browser sign-in, from the rows alone. Every session in it must
 * be unmarked (`client` null) and not a support session; the sign-in itself (the row with no
 * parent) must carry a browser's user agent: not the desktop or phone app's, and not empty (a
 * session created server-side for an app has none). A chain cut short by a missing parent is
 * not one. Exported for tests.
 */
export function isBrowserSignIn(
  chain: readonly Pick<ChainRow, "parentSessionId" | "userAgent" | "client" | "impersonationId">[],
): boolean {
  const root = chain.at(-1);
  if (!root || root.parentSessionId) return false;
  if (chain.some((r) => r.client !== null || r.impersonationId !== null)) return false;
  const ua = (root.userAgent ?? "").trim();
  const label = deviceLabel(ua).browser;
  return ua !== "" && label !== DESKTOP_APP_LABEL && label !== MOBILE_APP_LABEL;
}

interface DesktopAuthorizeRequest {
  /** The app's state; it comes back in the callback link and is checked again at the exchange. */
  state: string;
  /** PKCE S256 challenge made by the app. */
  codeChallenge: string;
  /** `S256`, the only method (absent means S256: the installed Tauri app never sends it). */
  codeChallengeMethod?: string;
  /**
   * The callback the page will open: when sent, exactly this environment's
   * (`academorix://auth/callback` in production, `academorix-staging://auth/callback` elsewhere).
   * Every code is bound to that address whether or not it is sent; the page opens the one the
   * answer names.
   */
  redirectUri?: string;
}

interface DesktopAuthorizeResponse {
  /** One-time code for this environment's callback; valid 60 s, once. */
  code: string;
  expiresAt: string;
  /** This environment's callback address (no query): the only place the page sends the code. */
  redirectUri: string;
}

/**
 * `POST /identity/desktop/authorize` — a one-time code for the desktop app, from the browser.
 *
 * Only a person's own browser sign-in can ask (see the file comment: decided from the session
 * rows). The sign-in must be recent (`sign_in_required` otherwise) and, where the account has
 * two-step verification, the session must also have proved a second factor in that time
 * (`step_up_required` otherwise: the page asks for a code with `POST /identity/me/step-up` and
 * tries again).
 */
export const authorizeDesktop = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/identity/desktop/authorize",
    sensitive: true,
  },
  async (req: DesktopAuthorizeRequest): Promise<DesktopAuthorizeResponse> =>
    guard(async () => {
      // `encore test` calls carry no headers at all: they stand for the console's own page.
      // Anywhere else a missing Origin is refused like a foreign one.
      const origin =
        requestOrigin() ??
        (appMeta().environment.type === "test"
          ? new URL(envConfig().consoleUrl).origin
          : undefined);
      return authorizeDesktopFrom(caller(), req, origin, requestContentType());
    }),
);

/** The mint's answer to a request it cannot read (value-free, the same as a malformed one). */
const invalidRequest = () =>
  coded.invalidArgument(
    "identity_sign_in_request_is_not_valid_start",
    "the sign-in request is not valid; start again from the app",
  );

/**
 * The mint itself, apart from the endpoint so tests can pass the request's `Origin` and
 * `Content-Type`. Every check is here; the endpoint only reads the headers. The flag comes first,
 * so a switched-off route answers `not_found` whatever the request looks like.
 */
export async function authorizeDesktopFrom(
  a: AuthData,
  req: DesktopAuthorizeRequest,
  origin: string | undefined,
  contentType?: string | readonly string[],
): Promise<DesktopAuthorizeResponse> {
  await requireDesktopSignIn();
  // JSON only (auth-read rule): a form or text body is refused before anything else is read.
  if (!desktopBodyTypeAllowed(contentType)) throw invalidRequest();
  if (a.actingFor)
    throw coded.permissionDenied(
      "identity_not_available_in_support_session",
      "not available in a support session",
    );
  const sessionId = sessionIdOf(a);
  if (a.method !== "session_cookie" || !sessionId)
    throw coded.unauthenticated("sign_in_required", "sign in on the web to continue");
  if (!(await desktopOriginAllowed(origin, a)))
    throw coded.permissionDenied(
      "identity_not_available_from_this_page",
      "not available from this page",
    );
  await refuseOperator(a.userID, () =>
    coded.permissionDenied(
      "identity_not_available_for_this_account",
      "not available for this account",
    ),
  );
  const env = envConfig().name;
  if (
    !STATE.test(req.state ?? "") ||
    !CHALLENGE.test(req.codeChallenge ?? "") ||
    !challengeMethodAllowed(req.codeChallengeMethod) ||
    !desktopRedirectAllowed(env, req.redirectUri)
  )
    throw invalidRequest();
  const uid = fromPublicId("user", a.userID);
  await hit(signupAttempts, DESKTOP_AUTHORIZE_LIMIT, a.userID);
  const again = () => coded.unauthenticated("sign_in_required", "sign in again to continue");
  const chain = await sessionChain(sessionId, uid);
  const self = chain[0];
  // The row decides, not the header that carried the credential.
  if (!self || !isBrowserSignIn(chain)) throw again();
  const signedInAt = Math.min(...chain.map((r) => new Date(r.createdAt).getTime()));
  const fresh = desktopFreshMs(await sessionMaxAgeHoursFor(uid));
  const now = Date.now();
  if (!(now - signedInAt <= fresh)) throw again();
  const user = await db.queryRow<{ totp: boolean | null }>`
    SELECT "twoFactorEnabled" AS totp FROM "user" WHERE id = ${uid}`;
  if (user?.totp === true) {
    const provedAt = self.secondFactorAt ? new Date(self.secondFactorAt).getTime() : 0;
    const factor = asSecondFactor(self.secondFactor);
    if (!factor || factor === "email_code" || !(now - provedAt <= fresh))
      throw coded.permissionDenied("step_up_required", STEP_UP_REQUIRED);
  }
  const code = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now + DESKTOP_CODE_TTL_MS);
  await db.exec`
    INSERT INTO desktop_sign_in_codes
      (code_hash, session_id, tenant_id, state_hash, code_challenge, signed_in_at,
       custom_host, expires_at, redirect_uri)
    VALUES (${desktopHash(code)}, ${sessionIdOf(a)}, ${a.tenantID}, ${desktopHash(req.state)},
            ${req.codeChallenge}, ${new Date(signedInAt)}, ${self.customHost}, ${expiresAt},
            ${desktopCallbackFor(env)})`;
  // Housekeeping: expired codes are useless; keep the table small.
  await db.exec`DELETE FROM desktop_sign_in_codes WHERE expires_at < now() - interval '1 hour'`;
  return { code, expiresAt: expiresAt.toISOString(), redirectUri: desktopCallbackFor(env) };
}

interface DesktopExchangeRequest {
  code: string;
  /** The PKCE verifier the challenge was made from. */
  codeVerifier: string;
  /** The state the app started with. */
  state: string;
  /**
   * The app's callback address (the Electron app always sends it): the one the code was bound to,
   * which is this environment's. The installed Tauri app sends none.
   */
  redirectUri?: string;
}

interface DesktopExchangeResponse {
  /** The app's own session token, for the OS keychain. */
  token: string;
  expiresAt: string;
}

const refused = () =>
  coded.permissionDenied(
    "identity_that_sign_in_expired_start_again_from",
    "that sign-in expired; start again from the app",
  );

/**
 * The exchange itself, apart from the endpoint so tests can pass a user agent and a
 * `Content-Type`. The code is burnt by the first statement that reads it, right or wrong; every
 * refusal is the same answer. A body that is not JSON is refused before the code is looked at.
 */
export async function exchangeDesktopCode(
  req: DesktopExchangeRequest,
  userAgent: string,
  contentType?: string | readonly string[],
): Promise<DesktopExchangeResponse> {
  await requireDesktopSignIn();
  if (!desktopBodyTypeAllowed(contentType)) throw refused();
  const code = req.code ?? "";
  const verifier = req.codeVerifier ?? "";
  const state = req.state ?? "";
  if (!CODE.test(code) || !VERIFIER.test(verifier) || !STATE.test(state)) throw refused();
  const used = await db.queryRow<{
    session_id: string;
    tenant_id: string | null;
    state_hash: string;
    code_challenge: string;
    signed_in_at: Date;
    custom_host: string | null;
    redirect_uri: string | null;
  }>`
    UPDATE desktop_sign_in_codes SET used_at = now()
    WHERE code_hash = ${desktopHash(code)} AND used_at IS NULL AND expires_at > now()
    RETURNING session_id, tenant_id, state_hash, code_challenge, signed_in_at, custom_host,
              redirect_uri`;
  if (!used) throw refused();
  // All three are always evaluated, so the answer's timing does not say which one was wrong. The
  // code is already burnt: a wrong callback address (another environment's app) spends it too.
  const stateOk = sameSecret(desktopHash(state), used.state_hash);
  const verifierOk = desktopVerifierMatches(verifier, used.code_challenge);
  const redirectOk = exchangeRedirectAllowed(envConfig().name, used.redirect_uri, req.redirectUri);
  if (!stateOk || !verifierOk || !redirectOk) throw refused();
  // The browser session must still be a person's live browser sign-in (it may have ended, or
  // the account may have joined the operator roster, in the 60 s).
  const from = await db.queryRow<{
    userId: string;
    name: string;
    personId: string | null;
    secondFactor: string | null;
    signInMethod: string | null;
    providerMfa: boolean | null;
  }>`
    SELECT s."userId", u.name, u."personId", s."secondFactor", s."signInMethod", s."providerMfa"
    FROM "session" s JOIN "user" u ON u.id = s."userId"
    WHERE s.id = ${used.session_id} AND s."expiresAt" > now() AND s."impersonationId" IS NULL`;
  if (!from) throw refused();
  const userID = toPublicId("user", from.userId);
  if (!isBrowserSignIn(await sessionChain(used.session_id, from.userId))) throw refused();
  await refuseOperator(userID, refused);
  const ctx = await getAuth().$context;
  // Better Auth's hooks run here: a deleted account is refused, the sign-in is recorded. The create
  // is marked as derived from the browser session, so an organization that requires single sign-on
  // lets its member's desktop app in only while that session is live (org-sso-rule.ts).
  const session = await runDerivedSessionCreate(
    { via: "desktop_exchange", priorSessionId: used.session_id },
    () => ctx.internalAdapter.createSession(from.userId, false, { userAgent }),
  ).catch(() => null);
  if (!session) throw refused();
  // The academy that was active in the browser, only while the member still belongs to it.
  const tenantId =
    used.tenant_id && (await membershipOf(userID, used.tenant_id)) ? used.tenant_id : null;
  const factor = asSecondFactor(from.secondFactor);
  try {
    // Marked as the app's on the row. Its age is the browser sign-in's, so the academy's session
    // lifetime is not restarted. How the browser signed in travels with it too (ACA-2778: a realm
    // judges the app's session by that way in, on every host). The factor the browser proved travels with it; its time does
    // not, so a destructive action in the app still asks for a fresh code (platform/service-kit/step-up.ts).
    await db.exec`
      UPDATE "session"
      SET "client" = 'desktop', "createdAt" = ${used.signed_in_at}, "customHost" = ${used.custom_host},
          "activeTenantId" = ${tenantId}, "secondFactor" = ${factor}, "secondFactorAt" = NULL,
          "signInMethod" = ${from.signInMethod}, "providerMfa" = ${from.providerMfa === true}
      WHERE id = ${session.id}`;
    const a = await authDataFor(
      {
        method: "bearer",
        userUuid: from.userId,
        name: from.name,
        personID: from.personId ?? null,
        sessionID: session.id,
        activeTenantId: tenantId,
        secondFactor: factor,
      },
      null,
    );
    await audit(a, "created", session.id);
  } catch {
    // Never leave a session nobody was told about.
    await db.exec`DELETE FROM "session" WHERE id = ${session.id}`;
    throw refused();
  }
  // Always tell the member, known device or not (the same mail is never sent twice).
  await desktopSignInDeps.alert({
    id: session.id,
    userId: from.userId,
    userAgent,
    createdAt: new Date(),
  });
  // Value-free: which kind of session, and whether an academy's audit log has it.
  info("desktop session created", { audited: tenantId !== null });
  return { token: session.token, expiresAt: new Date(session.expiresAt).toISOString() };
}

/**
 * `POST /identity/desktop/exchange` — public on purpose: the app has no session yet. Limited
 * per network; the code is burnt on the first attempt.
 */
export const exchangeDesktop = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/identity/desktop/exchange",
    sensitive: true,
  },
  async (req: DesktopExchangeRequest): Promise<DesktopExchangeResponse> =>
    guard(async () => {
      await hitIp(signupAttempts, DESKTOP_EXCHANGE_LIMIT);
      return exchangeDesktopCode(req, requestUserAgent(), requestContentType());
    }),
);

/**
 * `POST /identity/desktop/sign-out` — the app ends its own session: the row is deleted (the
 * token stops working at once) and the academy's audit log records it. Only the desktop app's
 * own session (the one this service created, `client = 'desktop'` on the row): the browser and
 * the mobile app sign out through Better Auth as before.
 */
export const signOutDesktop = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/identity/desktop/sign-out" },
  async (): Promise<{ ok: true }> =>
    guard(async () => {
      const a = caller();
      if (a.actingFor)
        throw coded.permissionDenied(
          "identity_not_available_in_support_session",
          "not available in a support session",
        );
      if (!sessionIdOf(a))
        throw coded.failedPrecondition(
          "identity_only_desktop_app_signs_out_here",
          "only the desktop app signs out here",
        );
      const gone = await db.queryRow<{ id: string }>`
        DELETE FROM "session"
        WHERE id = ${sessionIdOf(a)} AND "userId" = ${fromPublicId("user", a.userID)}
          AND "client" = 'desktop'
        RETURNING id`;
      if (!gone)
        throw coded.failedPrecondition(
          "identity_only_desktop_app_signs_out_here",
          "only the desktop app signs out here",
        );
      await audit(a, "revoked", gone.id);
      return { ok: true };
    }),
);
