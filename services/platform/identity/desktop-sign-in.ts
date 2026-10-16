import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { fromPublicId, uuidv7 } from "@academorix/db";
import { api, APIError } from "encore.dev/api";
import { info } from "encore.dev/log";

import { caller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { hit, hitIp, type RateLimitRule } from "../../lib/rate-limit";
import { getAuth } from "./better-auth";
import { signupAttempts } from "./cache";
import { db } from "./db";
import { asSecondFactor } from "./second-factor";

/*
 * Desktop sign-in (backlog 3D.4) — the Tauri console signs in through the SYSTEM browser and
 * keeps a bearer session token in the OS keychain, never a cookie in the webview.
 *
 *   POST /identity/desktop/handoff    signed in (cookie session of the system browser): swap the
 *                                     PKCE challenge the desktop app sent for a one-time code
 *   POST /identity/desktop/exchange   public: the code + the PKCE verifier → a NEW session token
 *                                     for the desktop (the browser's session stays the browser's)
 *
 * Why: WebAuthn (passkeys), OAuth redirects and SSO differ per webview (WKWebView, WebView2,
 * WebKitGTK) and often don't work at all; the system browser is the one place every method works.
 * The browser hands the result back through the `academorix://auth/callback` deep link, which any
 * other app on the machine may also register — so the link carries only a one-time code, and the
 * code is useless without the PKCE verifier (RFC 7636, S256) that never left the desktop app.
 *
 * The code is 256 random bits, valid 60 s, single use: it lives in Better Auth's own `verification`
 * table as `desktop-handoff:<sha256(code)>` (a database leak reveals no usable code) and is taken
 * with one `DELETE … RETURNING`, so two racing exchanges can't both win and a wrong verifier burns
 * it. Every failure answers the same `unauthenticated`. The new session goes through Better Auth's
 * `createSession`, so its hooks apply (deleted accounts are refused, the new-device alert fires).
 * `activeTenantId` is NOT carried over: the desktop enters an academy through `switchTenant`
 * like any sign-in. Only the second-factor stamp of the browser's session is copied (the Operator
 * Console needs it, spec 046), never `stepUpAt`. Support (impersonation) sessions can't hand off.
 * Nothing here logs a code, a challenge, a verifier or a token.
 */

/** How long a handoff code can be exchanged. */
export const HANDOFF_TTL_MS = 60_000;
/** The `verification.identifier` prefix of a handoff row. */
export const HANDOFF_PREFIX = "desktop-handoff:";
/** The user agent the desktop session is recorded with (the new-device alert reads "Academorix app"). */
export const DESKTOP_USER_AGENT = "Academorix/desktop";

/** Per signed-in user: 10 handoffs a minute is far more than a person opening a browser. */
export const HANDOFF_USER_LIMIT = {
  bucket: "desktop-handoff-user",
  max: 10,
  windowMs: 60_000,
} as const satisfies RateLimitRule;
/** Per network: a code is single-use and unguessable, this only blunts brute-force noise. */
export const EXCHANGE_IP_LIMIT = {
  bucket: "desktop-exchange-ip",
  max: 30,
  windowMs: 60_000,
} as const satisfies RateLimitRule;

/** RFC 7636 S256 challenge: base64url(SHA-256(verifier)), always 43 characters. */
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
/** RFC 7636 code verifier: 43–128 unreserved characters. */
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
/** A handoff code: 32 random bytes, base64url. */
const CODE = /^[A-Za-z0-9_-]{43}$/;

/** The PKCE S256 challenge of `verifier` (exported for tests). */
export const challengeOf = (verifier: string): string =>
  createHash("sha256").update(verifier).digest("base64url");

/** The `verification.identifier` a code is stored under: its hash, never the code. */
export const handoffIdentifier = (code: string): string =>
  `${HANDOFF_PREFIX}${createHash("sha256").update(code).digest("hex")}`;

/** Whether `verifier` is the one `challenge` was made from (constant-time). */
export function verifierMatches(verifier: string, challenge: string): boolean {
  if (!VERIFIER.test(verifier) || !CHALLENGE.test(challenge)) return false;
  const a = Buffer.from(challengeOf(verifier));
  const b = Buffer.from(challenge);
  return a.length === b.length && timingSafeEqual(a, b);
}

interface Handoff {
  /** The user's Better Auth id (uuid). */
  u: string;
  /** The PKCE challenge. */
  c: string;
  /** The second factor the browser sign-in completed, or null. */
  f: string | null;
}

export interface DesktopHandoffRequest {
  /** base64url(SHA-256(code_verifier)); the desktop app keeps the verifier in memory. */
  challenge: string;
}

export interface DesktopHandoffResponse {
  /** One-time, 60 seconds; goes back to the desktop app in `academorix://auth/callback?code=…`. */
  code: string;
}

export interface DesktopExchangeRequest {
  code: string;
  /** The PKCE code verifier the challenge was made from. */
  verifier: string;
}

export interface DesktopExchangeResponse {
  /** The desktop's own Better Auth session token: the app keeps it in the OS keychain. */
  token: string;
}

const refused = () => APIError.unauthenticated("that sign-in expired; start again from the app");

export const desktopHandoff = api(
  { expose: true, auth: true, method: "POST", path: "/identity/desktop/handoff", sensitive: true },
  async (req: DesktopHandoffRequest): Promise<DesktopHandoffResponse> =>
    guard(async () => {
      const a = caller();
      if (a.actingFor)
        throw APIError.permissionDenied("Support access can't sign in a desktop app");
      // Only the system browser's cookie session may hand off: not a JWT, an API key or a bearer.
      if (a.method !== "session_cookie" || !a.sessionID)
        throw APIError.failedPrecondition("Sign in on the web to continue in the desktop app");
      if (!CHALLENGE.test(req.challenge ?? ""))
        throw APIError.invalidArgument("challenge is invalid");
      const uid = fromPublicId("user", a.userID);
      await hit(signupAttempts, HANDOFF_USER_LIMIT, uid);
      const origin = await db.queryRow<{ factor: string | null }>`
        SELECT "secondFactor" AS factor FROM "session" WHERE id = ${a.sessionID} AND "userId" = ${uid}`;
      if (!origin) throw APIError.unauthenticated("invalid or missing credentials");
      const code = randomBytes(32).toString("base64url");
      const value: Handoff = { u: uid, c: req.challenge, f: asSecondFactor(origin.factor) };
      // Housekeeping: codes nobody exchanged are swept by the next handoff.
      await db.exec`DELETE FROM verification WHERE identifier LIKE ${`${HANDOFF_PREFIX}%`} AND "expiresAt" < now()`;
      await db.exec`
        INSERT INTO verification (id, identifier, value, "expiresAt")
        VALUES (${uuidv7()}, ${handoffIdentifier(code)}, ${JSON.stringify(value)},
                ${new Date(Date.now() + HANDOFF_TTL_MS)})`;
      return { code };
    }),
);

export const desktopExchange = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/identity/desktop/exchange",
    sensitive: true,
  },
  async (req: DesktopExchangeRequest): Promise<DesktopExchangeResponse> =>
    guard(async () => {
      await hitIp(signupAttempts, EXCHANGE_IP_LIMIT);
      if (!CODE.test(req.code ?? "") || !VERIFIER.test(req.verifier ?? "")) throw refused();
      // One statement: the code is gone whether or not the rest succeeds (single use).
      const row = await db.queryRow<{ value: string; live: boolean }>`
        DELETE FROM verification WHERE identifier = ${handoffIdentifier(req.code)}
        RETURNING value, ("expiresAt" > now()) AS live`;
      if (!row?.live) throw refused();
      let h: Handoff;
      try {
        h = JSON.parse(row.value) as Handoff;
      } catch {
        throw refused();
      }
      if (!verifierMatches(req.verifier, h.c)) throw refused();
      const ctx = await getAuth().$context;
      // Better Auth's own hooks run here: a deleted account is refused, a new device is noted.
      const session = await ctx.internalAdapter
        .createSession(h.u, false, { userAgent: DESKTOP_USER_AGENT })
        .catch(() => null);
      if (!session) throw refused();
      const factor = asSecondFactor(h.f);
      if (factor)
        await db.exec`UPDATE "session" SET "secondFactor" = ${factor} WHERE id = ${session.id}`;
      info("desktop session issued");
      return { token: session.token };
    }),
);
