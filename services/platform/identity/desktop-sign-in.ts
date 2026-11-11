import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { fromPublicId, toPublicId } from "@academorix/db";
import { currentRequest } from "encore.dev";
import { api, APIError } from "encore.dev/api";

import type { AuthData } from "../../lib/auth-data";
import { caller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { hit, hitIp, type RateLimitRule } from "../../lib/rate-limit";
import { STEP_UP_REQUIRED } from "../../lib/step-up";
import { recordAudit } from "./audit-publish";
import { authDataFor } from "./auth";
import { getAuth } from "./better-auth";
import { signupAttempts } from "./cache";
import { db } from "./db";
import { membershipOf } from "./membership-store";
import { asSecondFactor } from "./second-factor";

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
 *      `academorix://auth/callback?code=…&state=…`;
 *   3. the app checks the state and calls `POST /identity/desktop/exchange` with the code, the
 *      verifier and the state, and gets a session token of its own for the OS keychain.
 *
 * The callback link can be claimed by any program on the computer, so it carries a code, never a
 * token, and the code is useless without the verifier and the state that never left the app.
 *
 * The desktop session is an ordinary session row created by Better Auth (so its hooks run: a
 * deleted account is refused, the new-device alert is sent), with the same lifetime and refresh
 * as the mobile app's. It is NOT a child of the browser's session: signing out of the browser
 * leaves the app signed in, like a phone. It is listed with the member's other sessions, ended by
 * `POST /identity/desktop/sign-out`, by "sign out everywhere" and by a password reset. The
 * academy is the one active in the browser when Continue was pressed (from AuthData, never from
 * the request), kept only while the member still belongs to it.
 *
 * Nothing here logs a code, a challenge, a verifier, a state or a token. No Idempotency-Key:
 * authorize mints a fresh short-lived code each call and exchange is single use by construction,
 * so a replay must fail, not return the earlier token.
 */

/** How long a code can be exchanged. */
export const DESKTOP_CODE_TTL_MS = 60_000;

/**
 * How recent the browser's sign-in (or its last second-factor proof) must be to sign the app in.
 * Better Auth's own "fresh session" age: older than this and the page asks to sign in again.
 */
export const DESKTOP_FRESH_MS = 24 * 60 * 60_000;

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

/** The marker the app's webview puts in its user agent (`src-tauri/src/shell.rs`). */
const DESKTOP_UA_TOKEN = "AcademorixDesktop/";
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

interface DesktopAuthorizeRequest {
  /** The app's state; it comes back in the callback link and is checked again at the exchange. */
  state: string;
  /** PKCE S256 challenge made by the app. */
  codeChallenge: string;
}

interface DesktopAuthorizeResponse {
  /** One-time code for `academorix://auth/callback`; valid 60 s, once. */
  code: string;
  expiresAt: string;
}

/**
 * `POST /identity/desktop/authorize` — a one-time code for the desktop app, from the browser.
 *
 * Only a person's own browser session can ask: a cookie session, not a bearer (so the app
 * cannot mint more apps), a JWT, an API key or a support session. The sign-in must be recent
 * (`sign_in_required` otherwise) and, where the account has two-step verification on, the
 * session must have proved a second factor (`step_up_required` otherwise: the page asks for a
 * code with `POST /identity/me/step-up` and tries again).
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
      const a = caller();
      if (a.actingFor) throw APIError.permissionDenied("not available in a support session");
      if (a.method !== "session_cookie" || !a.sessionID)
        throw coded.unauthenticated("sign_in_required", "sign in on the web to continue");
      if (!STATE.test(req.state ?? "") || !CHALLENGE.test(req.codeChallenge ?? ""))
        throw APIError.invalidArgument(
          "the sign-in request is not valid; start again from the app",
        );
      const uid = fromPublicId("user", a.userID);
      await hit(signupAttempts, DESKTOP_AUTHORIZE_LIMIT, a.userID);
      const s = await db.queryRow<{
        createdAt: Date;
        secondFactor: string | null;
        secondFactorAt: Date | null;
        totp: boolean | null;
      }>`
        SELECT s."createdAt", s."secondFactor", s."secondFactorAt", u."twoFactorEnabled" AS totp
        FROM "session" s JOIN "user" u ON u.id = s."userId"
        WHERE s.id = ${a.sessionID} AND s."userId" = ${uid} AND s."expiresAt" > now()
          AND s."impersonationId" IS NULL`;
      if (!s) throw coded.unauthenticated("sign_in_required", "sign in again to continue");
      const proved = Math.max(
        new Date(s.createdAt).getTime(),
        s.secondFactorAt ? new Date(s.secondFactorAt).getTime() : 0,
      );
      if (!(Date.now() - proved <= DESKTOP_FRESH_MS))
        throw coded.unauthenticated("sign_in_required", "sign in again to continue");
      if (s.totp === true && !asSecondFactor(s.secondFactor))
        throw coded.permissionDenied("step_up_required", STEP_UP_REQUIRED);
      const code = randomBytes(32).toString("base64url");
      const expiresAt = new Date(Date.now() + DESKTOP_CODE_TTL_MS);
      await db.exec`
        INSERT INTO desktop_sign_in_codes
          (code_hash, session_id, tenant_id, state_hash, code_challenge, expires_at)
        VALUES (${desktopHash(code)}, ${a.sessionID}, ${a.tenantID}, ${desktopHash(req.state)},
                ${req.codeChallenge}, ${expiresAt})`;
      // Housekeeping: expired codes are useless; keep the table small.
      await db.exec`DELETE FROM desktop_sign_in_codes WHERE expires_at < now() - interval '1 hour'`;
      return { code, expiresAt: expiresAt.toISOString() };
    }),
);

interface DesktopExchangeRequest {
  code: string;
  /** The PKCE verifier the challenge was made from. */
  codeVerifier: string;
  /** The state the app started with. */
  state: string;
}

interface DesktopExchangeResponse {
  /** The app's own session token, for the OS keychain. */
  token: string;
  expiresAt: string;
}

const refused = () => APIError.permissionDenied("that sign-in expired; start again from the app");

/**
 * The exchange itself, apart from the endpoint so tests can pass a user agent. The code is burnt
 * by the first statement, right or wrong; every refusal is the same answer.
 */
export async function exchangeDesktopCode(
  req: DesktopExchangeRequest,
  userAgent: string,
): Promise<DesktopExchangeResponse> {
  const code = req.code ?? "";
  const verifier = req.codeVerifier ?? "";
  const state = req.state ?? "";
  if (!CODE.test(code) || !VERIFIER.test(verifier) || !STATE.test(state)) throw refused();
  const used = await db.queryRow<{
    session_id: string;
    tenant_id: string | null;
    state_hash: string;
    code_challenge: string;
  }>`
    UPDATE desktop_sign_in_codes SET used_at = now()
    WHERE code_hash = ${desktopHash(code)} AND used_at IS NULL AND expires_at > now()
    RETURNING session_id, tenant_id, state_hash, code_challenge`;
  if (!used) throw refused();
  // Both are always evaluated, so the answer's timing does not say which one was wrong.
  const stateOk = sameSecret(desktopHash(state), used.state_hash);
  const verifierOk = desktopVerifierMatches(verifier, used.code_challenge);
  if (!stateOk || !verifierOk) throw refused();
  // The browser session must still be a person's live session (it may have ended in the 60 s).
  const from = await db.queryRow<{
    userId: string;
    name: string;
    personId: string | null;
    secondFactor: string | null;
  }>`
    SELECT s."userId", u.name, u."personId", s."secondFactor"
    FROM "session" s JOIN "user" u ON u.id = s."userId"
    WHERE s.id = ${used.session_id} AND s."expiresAt" > now() AND s."impersonationId" IS NULL`;
  if (!from) throw refused();
  const ctx = await getAuth().$context;
  // Better Auth's hooks run here: a deleted account is refused, a new device is alerted.
  const session = await ctx.internalAdapter
    .createSession(from.userId, false, { userAgent })
    .catch(() => null);
  if (!session) throw refused();
  const userID = toPublicId("user", from.userId);
  // The academy that was active in the browser, only while the member still belongs to it.
  const tenantId =
    used.tenant_id && (await membershipOf(userID, used.tenant_id)) ? used.tenant_id : null;
  const factor = asSecondFactor(from.secondFactor);
  try {
    // The factor the browser sign-in proved travels with it; its time does not, so a
    // destructive action in the app still asks for a fresh code (lib/step-up.ts).
    await db.exec`
      UPDATE "session" SET "activeTenantId" = ${tenantId}, "secondFactor" = ${factor}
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
      return exchangeDesktopCode(req, requestUserAgent());
    }),
);

/**
 * `POST /identity/desktop/sign-out` — the app ends its own session: the row is deleted (the
 * token stops working at once) and the academy's audit log records it. Only the desktop app's
 * own bearer session (the one this service created, marked by its user agent): the browser and
 * the mobile app sign out through Better Auth as before.
 */
export const signOutDesktop = api(
  { expose: true, auth: true, method: "POST", path: "/identity/desktop/sign-out" },
  async (): Promise<{ ok: true }> =>
    guard(async () => {
      const a = caller();
      if (a.actingFor) throw APIError.permissionDenied("not available in a support session");
      if (a.method !== "bearer" || !a.sessionID)
        throw APIError.failedPrecondition("only the desktop app signs out here");
      const gone = await db.queryRow<{ id: string }>`
        DELETE FROM "session"
        WHERE id = ${a.sessionID} AND "userId" = ${fromPublicId("user", a.userID)}
          AND "userAgent" LIKE ${`%${DESKTOP_UA_TOKEN}%`}
        RETURNING id`;
      if (!gone) throw APIError.failedPrecondition("only the desktop app signs out here");
      await audit(a, "revoked", gone.id);
      return { ok: true };
    }),
);
