import { fromPublicId } from "@academorix/db";
import { api } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { config } from "~encore/clients";

import { caller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { hit, hitIp, type RateLimitRule } from "../../../../../../platform/service-kit/rate-limit";
import { signupAttempts } from "../../../infra/cache";
import {
  revokeRefreshFamily,
  rotateRefreshToken,
  startRefreshFamily,
  type TokenPair,
} from "./refresh-token-store";
import { sessionIdOf } from "./session-ref";

/*
 * Session tokens hardened (ACA-2783): the three routes a bearer client uses. Rules and the threat
 * model: refresh-token-rule.ts; the store: refresh-token-store.ts.
 *
 *   POST /identity/tokens/start    the app's own session token (bearer) → the first pair; the
 *                                  session becomes refresh-bound (its token stops working)
 *   POST /identity/tokens/refresh  a refresh token → the next pair (single use; a reuse ends the
 *                                  family and the session)
 *   POST /identity/tokens/revoke   a refresh token → the family and its session end (sign out)
 *
 * /tokens/start is behind the platform flag `identity.refreshRotation` (on in development and
 * staging, off in production until the phone app that uses it has shipped and passed its staging
 * run): off or unreadable, it refuses and the app keeps its session token exactly as an older app
 * does. Refresh and revoke never wait for the flag: a family that exists keeps working (switching
 * the flag off must not sign anyone out), and its own rules still end it.
 */

/** The platform flag (packages/academorix/api/src/core/flags.ts). */
export const REFRESH_ROTATION_FLAG = "identity.refreshRotation";

/** Per account: an app starts a family once per sign-in. */
export const TOKEN_START_LIMIT = {
  bucket: "token-start-user",
  max: 10,
  windowMs: 60_000,
} as const satisfies RateLimitRule;

/** Per network: a token is 256 random bits; the limit blunts noise, not guessing. */
export const TOKEN_REFRESH_LIMIT = {
  bucket: "token-refresh-ip",
  max: 120,
  windowMs: 60_000,
} as const satisfies RateLimitRule;

export const TOKEN_REVOKE_LIMIT = {
  bucket: "token-revoke-ip",
  max: 30,
  windowMs: 60_000,
} as const satisfies RateLimitRule;

const FLAG_CACHE_MS = 30_000;
let flagCache: { on: boolean; at: number } | null = null;

/** Forgets the cached reading (tests). */
export function resetRefreshRotationFlagCache(): void {
  flagCache = null;
}

async function readRefreshRotationFlag(): Promise<boolean> {
  if (flagCache && Date.now() - flagCache.at < FLAG_CACHE_MS) return flagCache.on;
  try {
    const answer = await config.platformCapabilityFlag({ key: REFRESH_ROTATION_FLAG });
    const on = answer.source === "store" && answer.on;
    flagCache = { on, at: Date.now() };
    return on;
  } catch (e) {
    warn("refresh rotation: flag unreadable; apps keep their session token", {
      error: e instanceof Error ? e.name : "error",
    });
    return false;
  }
}

/** Where the flag is read; a test switches it in its own process by replacing `flag`. */
export const refreshRotationGate: { flag: () => Promise<boolean> } = {
  flag: readRefreshRotationFlag,
};

/** The one answer to a start the server will not make: the app keeps its session token. */
const notAvailable = () =>
  coded.failedPrecondition(
    "identity_refresh_not_available",
    "keep using this session; token rotation is not available for it",
  );

/** The one answer to every refresh that is refused: unknown, spent, expired, idle or ended. */
const sessionEnded = () =>
  coded.unauthenticated("identity_session_ended", "the session ended; sign in again");

export interface RefreshTokenRequest {
  /** The refresh token (`amr_…`) the last start or refresh answered. */
  refreshToken: string;
}

/**
 * `POST /identity/tokens/start` — the phone or desktop app trades its own session token (sent as
 * the bearer) for a refresh family. Only that app's own session (`session.client`), never a
 * browser cookie, a support or realm-host session, an access JWT or an API key.
 */
export const startTokens = api(
  { expose: true, auth: true, method: "POST", path: "/identity/tokens/start", sensitive: true },
  async (): Promise<TokenPair> =>
    guard(async () => {
      const a = caller();
      await hit(signupAttempts, TOKEN_START_LIMIT, a.userID);
      if (!(await refreshRotationGate.flag())) throw notAvailable();
      const sessionId = sessionIdOf(a);
      if (!sessionId) throw notAvailable();
      const result = await startRefreshFamily(sessionId, fromPublicId("user", a.userID), {
        method: a.method,
        impersonated: a.actingFor !== null,
        realmKind: a.realm?.kind ?? null,
      });
      if (typeof result === "string") {
        info("refresh family refused", { reason: result });
        throw notAvailable();
      }
      return result;
    }),
);

/**
 * `POST /identity/tokens/refresh` — public on purpose: the refresh token is the credential (the
 * access JWT may have expired). Single use; every refusal is the same `identity_session_ended`.
 */
export const refreshTokens = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/identity/tokens/refresh",
    sensitive: true,
  },
  async (req: RefreshTokenRequest): Promise<TokenPair> =>
    guard(async () => {
      await hitIp(signupAttempts, TOKEN_REFRESH_LIMIT);
      const out = await rotateRefreshToken(req.refreshToken);
      if (out.kind === "rotated") return out.pair;
      if (out.kind === "retry")
        throw coded.aborted("identity_refresh_try_again", "try again in a moment");
      throw sessionEnded();
    }),
);

/**
 * `POST /identity/tokens/revoke` — the app signs out with its refresh token: the family and its
 * session end. Always answers ok (nothing about the token is revealed).
 */
export const revokeTokens = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/identity/tokens/revoke",
    sensitive: true,
  },
  async (req: RefreshTokenRequest): Promise<{ ok: true }> =>
    guard(async () => {
      await hitIp(signupAttempts, TOKEN_REVOKE_LIMIT);
      await revokeRefreshFamily(req.refreshToken);
      return { ok: true };
    }),
);
