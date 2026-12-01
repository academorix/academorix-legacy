import { toPublicId, uuidv7 } from "@academorix/db";
import { warn } from "encore.dev/log";
import type { Transaction } from "encore.dev/storage/sqldb";

import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { verifyAccessJwt } from "../services/jwks.service";
import {
  ACCESS_TOKEN_SECONDS,
  LIVE_FAMILY_CACHE_MS,
  hashRefreshToken,
  isRefreshTokenShaped,
  memberIdleLimitMs,
  newRefreshToken,
  refreshExpiry,
  refreshStartRefusal,
  refreshVerdict,
  reuseAlertDedupe,
  sessionClientOf,
  type RefreshStartFacts,
  type RefreshStartRefusal,
} from "./refresh-token-rule";
import {
  recordSecurityEvent,
  recordSecurityEventIn,
} from "../../security/services/security-events-store.service";
import { sessionMaxAgeHoursFor } from "../../security/services/security-settings.service";
import { sendSignInAlert } from "../../sign_in/services/sign-in-alert.service";

/*
 * Refresh-token families (ACA-2783): the store. Rules and the threat model are in
 * refresh-token-rule.ts; the endpoints in refresh-tokens.ts. Every token is stored as its SHA-256;
 * nothing here logs a token, a JWT or a session token.
 */

/** What a bearer client holds after a start or a refresh. */
export interface TokenPair {
  /** The access JWT (ten minutes). */
  accessToken: string;
  accessExpiresAt: string;
  /** The next refresh token: single use. */
  refreshToken: string;
  refreshExpiresAt: string;
}

/** `exp` (ms) of a JWT this service just minted, or the configured life from now. */
function accessExpiry(jwt: string, now: number): number {
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString(),
    );
    const exp =
      typeof payload === "object" && payload !== null && "exp" in payload ? payload.exp : null;
    if (typeof exp === "number") return exp * 1000;
  } catch {
    // fall through to the configured life
  }
  return now + ACCESS_TOKEN_SECONDS * 1000;
}

/**
 * The access JWT for a session, minted by Better Auth's jwt plugin (better-auth.ts: ten minutes,
 * its payload names the session and, for a bound session, `rot`). Server-side only: the session
 * token never leaves this process. Its session read also slides the session's expiry the way Better
 * Auth always did (`updateAge`). Null when Better Auth would not mint (the session ended).
 */
export const refreshTokenPorts = {
  async mint(sessionToken: string): Promise<string | null> {
    try {
      const r = await getAuth().api.getToken({
        headers: new Headers({ authorization: `Bearer ${sessionToken}` }),
      });
      return typeof r?.token === "string" ? r.token : null;
    } catch (e) {
      warn("access token not minted", { error: e instanceof Error ? e.name : "error" });
      return null;
    }
  },
  /**
   * The new-sign-in email after a reuse (sign-in-alert.ts), under the reuse's own key
   * (`reuseAlertDedupe`): never deduped against the session's sign-in email.
   */
  alert: sendSignInAlert,
};

async function idleLimitFor(userUuid: string, client: string | null): Promise<number> {
  return memberIdleLimitMs(sessionClientOf(client), await sessionMaxAgeHoursFor(userUuid));
}

function pair(access: string, refresh: string, refreshExpiresAt: number, now: number): TokenPair {
  return {
    accessToken: access,
    accessExpiresAt: new Date(accessExpiry(access, now)).toISOString(),
    refreshToken: refresh,
    refreshExpiresAt: new Date(refreshExpiresAt).toISOString(),
  };
}

const liveCache = new Map<string, { at: number; live: boolean }>();

/** Forgets what the authHandler cached about a session's family (after it ends; tests). */
export function forgetLiveFamily(sessionId?: string): void {
  if (sessionId) liveCache.delete(sessionId);
  else liveCache.clear();
}

/**
 * Whether the session behind a rotated access JWT (`rot`) still has a live family: the authHandler
 * refuses the JWT otherwise, so a family that ended (a reuse, sign out, idle) takes its access
 * tokens with it within LIVE_FAMILY_CACHE_MS instead of their ten-minute expiry.
 */
export async function familyLiveForSession(sessionId: string, now = Date.now()): Promise<boolean> {
  const hit = liveCache.get(sessionId);
  if (hit && now - hit.at < LIVE_FAMILY_CACHE_MS) return hit.live;
  const row = await db.queryRow<{ live: boolean }>`
    SELECT true AS live FROM refresh_families f JOIN "session" s ON s.id = f.session_id
    WHERE f.session_id = ${sessionId} AND f.ended_at IS NULL AND s."expiresAt" > now()
      AND s."refreshBound"`;
  const live = row?.live === true;
  if (liveCache.size > 20_000) liveCache.clear();
  liveCache.set(sessionId, { at: now, live });
  return live;
}

/**
 * Trades a session's own token for a family: the session becomes refresh-bound (its token is
 * refused from now on) and the first pair is answered. `facts` are the caller's (AuthData); the row
 * is read again under a lock. A refusal leaves the session exactly as it was (the app keeps using
 * its session token, as an older app does).
 */
export async function startRefreshFamily(
  sessionId: string,
  userUuid: string,
  facts: Pick<RefreshStartFacts, "method" | "impersonated" | "realmKind">,
  now = Date.now(),
): Promise<TokenPair | RefreshStartRefusal> {
  const tx = await db.begin();
  let familyId: string;
  let refresh: string;
  let refreshExpiresAt: number;
  let sessionToken: string;
  try {
    const s = await tx.queryRow<{
      token: string;
      client: string | null;
      expiresAt: Date;
      refreshBound: boolean;
      realmKind: string | null;
      impersonationId: string | null;
    }>`
      SELECT token, "client", "expiresAt", "refreshBound", "realmKind", "impersonationId"
      FROM "session"
      WHERE id = ${sessionId} AND "userId" = ${userUuid} AND "expiresAt" > now()
      FOR UPDATE`;
    if (!s) {
      await tx.rollback();
      return "not_bearer";
    }
    const refused = refreshStartRefusal({
      method: facts.method,
      impersonated: facts.impersonated || s.impersonationId !== null,
      realmKind: facts.realmKind ?? s.realmKind,
      client: s.client,
      refreshBound: s.refreshBound,
    });
    if (refused) {
      await tx.rollback();
      return refused;
    }
    const idle = await idleLimitFor(userUuid, s.client);
    familyId = uuidv7();
    refresh = newRefreshToken();
    refreshExpiresAt = refreshExpiry(now, idle, s.expiresAt.getTime());
    sessionToken = s.token;
    await tx.exec`
      INSERT INTO refresh_families (id, session_id, user_id, client)
      VALUES (${familyId}, ${sessionId}, ${userUuid}, ${sessionClientOf(s.client)})`;
    await tx.exec`
      INSERT INTO refresh_tokens (token_hash, family_id, generation, expires_at)
      VALUES (${hashRefreshToken(refresh)}, ${familyId}, 1, ${new Date(refreshExpiresAt)})`;
    await tx.exec`UPDATE "session" SET "refreshBound" = true WHERE id = ${sessionId}`;
    await tx.commit();
  } catch (e) {
    await tx.rollback().catch(() => undefined);
    throw e;
  }
  forgetLiveFamily(sessionId);
  // Minted after the bind, so the JWT carries `rot` (and the authHandler checks its family).
  const access = await refreshTokenPorts.mint(sessionToken);
  if (!access) {
    // Nothing reached the app: undo the bind, so its session token still works.
    await db.exec`DELETE FROM refresh_families WHERE id = ${familyId}`;
    await db.exec`UPDATE "session" SET "refreshBound" = false WHERE id = ${sessionId}`;
    forgetLiveFamily(sessionId);
    return "not_bearer";
  }
  return pair(access, refresh, refreshExpiresAt, now);
}

/** What a refresh answered: a new pair, a refusal, or "try again" (nothing was spent). */
export type RefreshOutcome =
  | { kind: "rotated"; pair: TokenPair }
  | { kind: "refused" }
  | { kind: "retry" };

interface FamilyRow {
  id: string;
  session_id: string;
  user_id: string;
  client: string;
  last_used_at: Date;
  ended_at: Date | null;
}

/** Ends a family and its session inside `tx`; the session's delete trigger leaves the reason. */
async function endFamilyIn(
  tx: Transaction,
  f: Pick<FamilyRow, "id" | "session_id">,
  reason: "reuse" | "idle" | "expired" | "signed_out" | "session_ended",
): Promise<void> {
  await tx.exec`
    UPDATE refresh_families SET ended_at = now(), ended_reason = ${reason}
    WHERE id = ${f.id} AND ended_at IS NULL`;
  await tx.exec`DELETE FROM "session" WHERE id = ${f.session_id}`;
}

/**
 * Spends a refresh token and answers the next pair, or refuses (value-free) and, when the rules say
 * so, ends the family and its session: a reuse records `session.refresh_reused` and sends the
 * new-sign-in email; an idle or expired family records `session.ended_by_policy`.
 */
export async function rotateRefreshToken(token: string, now = Date.now()): Promise<RefreshOutcome> {
  if (!isRefreshTokenShaped(token)) return { kind: "refused" };
  const hash = hashRefreshToken(token);
  const found = await db.queryRow<{ family_id: string }>`
    SELECT family_id FROM refresh_tokens WHERE token_hash = ${hash}`;
  if (!found) return { kind: "refused" };
  const tx = await db.begin();
  let reused: {
    sessionId: string;
    userId: string;
    userAgent: string | null;
    familyId: string;
    generation: number;
  } | null = null;
  try {
    // The family row is the lock: two refreshes of one family run one after the other.
    const f = await tx.queryRow<FamilyRow>`
      SELECT id, session_id, user_id, client, last_used_at, ended_at
      FROM refresh_families WHERE id = ${found.family_id} FOR UPDATE`;
    // Read after the lock (a fresh snapshot per statement): a token spent by the refresh that held
    // the lock is seen as spent here.
    const t = await tx.queryRow<{ used_at: Date | null; expires_at: Date; generation: number }>`
      SELECT used_at, expires_at, generation FROM refresh_tokens WHERE token_hash = ${hash}`;
    if (!f || !t) {
      await tx.rollback();
      return { kind: "refused" };
    }
    const s = await tx.queryRow<{
      token: string;
      expiresAt: Date;
      createdAt: Date;
      userAgent: string | null;
    }>`
      SELECT token, "expiresAt", "createdAt", "userAgent" FROM "session"
      WHERE id = ${f.session_id} AND "userId" = ${f.user_id} AND "refreshBound"`;
    const maxAgeHours = await sessionMaxAgeHoursFor(f.user_id);
    const sessionLive =
      !!s && s.expiresAt.getTime() > now && now - s.createdAt.getTime() <= maxAgeHours * 3_600_000;
    const idleLimitMs = memberIdleLimitMs(sessionClientOf(f.client), maxAgeHours);
    const verdict = refreshVerdict(
      {
        usedAt: t.used_at ? t.used_at.getTime() : null,
        tokenExpiresAt: t.expires_at.getTime(),
        familyEndedAt: f.ended_at ? f.ended_at.getTime() : null,
        familyLastUsedAt: f.last_used_at.getTime(),
        idleLimitMs,
        sessionLive,
      },
      now,
    );
    if (verdict.kind === "reuse") {
      await endFamilyIn(tx, f, "reuse");
      await recordSecurityEventIn(tx, {
        action: "session.refresh_reused",
        subjectId: toPublicId("user", f.user_id),
        details: { client: f.client, generation: t.generation },
      });
      await tx.commit();
      reused = {
        sessionId: f.session_id,
        userId: f.user_id,
        userAgent: s?.userAgent ?? null,
        familyId: f.id,
        generation: t.generation,
      };
    } else if (verdict.kind === "refuse") {
      if (verdict.end) {
        await endFamilyIn(tx, f, verdict.end);
        await tx.commit();
        await recordSecurityEvent({
          action: "session.ended_by_policy",
          subjectId: toPublicId("user", f.user_id),
          details: { reason: verdict.end, client: f.client },
        });
      } else await tx.rollback();
      forgetLiveFamily(f.session_id);
      return { kind: "refused" };
    } else {
      // Spend it (the lock makes this the only refresh of the family right now; the condition
      // still fails closed: a token found spent here is a reuse on the next try, never a pair).
      const spent = await tx.queryRow<{ hash: string }>`
        UPDATE refresh_tokens SET used_at = now()
        WHERE token_hash = ${hash} AND used_at IS NULL RETURNING token_hash AS hash`;
      if (!spent || !s) {
        await tx.rollback();
        return { kind: "refused" };
      }
      const next = newRefreshToken();
      const nextExpiresAt = refreshExpiry(now, idleLimitMs, s.expiresAt.getTime());
      await tx.exec`
        INSERT INTO refresh_tokens (token_hash, family_id, generation, expires_at)
        VALUES (${hashRefreshToken(next)}, ${f.id}, ${t.generation + 1}, ${new Date(nextExpiresAt)})`;
      await tx.exec`UPDATE refresh_families SET last_used_at = now() WHERE id = ${f.id}`;
      // Minted before the commit: a mint that fails rolls the spend back, so the app's token still
      // works on its next try (a lost answer after the commit is a reuse, by design).
      const access = await refreshTokenPorts.mint(s.token);
      if (!access) {
        await tx.rollback();
        return { kind: "retry" };
      }
      await tx.commit();
      void db.exec`UPDATE "session" SET "lastActiveAt" = now() WHERE id = ${f.session_id}`.catch(
        () => undefined,
      );
      return { kind: "rotated", pair: pair(access, next, nextExpiresAt, now) };
    }
  } catch (e) {
    await tx.rollback().catch(() => undefined);
    throw e;
  }
  if (!reused) return { kind: "refused" };
  // A reuse: the family and its session are over. Tell the person (the email of a new sign-in).
  forgetLiveFamily(reused.sessionId);
  await refreshTokenPorts.alert(
    {
      id: reused.sessionId,
      userId: reused.userId,
      userAgent: reused.userAgent,
      createdAt: new Date(now),
    },
    reuseAlertDedupe(reused.familyId, reused.generation),
  );
  return { kind: "refused" };
}

/**
 * The app signs out with its refresh token: the family ends and its session is deleted. Answers
 * nothing about the token (unknown, spent or ended all look the same, RFC 7009).
 */
export async function revokeRefreshFamily(token: string): Promise<void> {
  if (!isRefreshTokenShaped(token)) return;
  const found = await db.queryRow<{ family_id: string }>`
    SELECT family_id FROM refresh_tokens WHERE token_hash = ${hashRefreshToken(token)}`;
  if (!found) return;
  const tx = await db.begin();
  try {
    const f = await tx.queryRow<FamilyRow>`
      SELECT id, session_id, user_id, client, last_used_at, ended_at
      FROM refresh_families WHERE id = ${found.family_id} FOR UPDATE`;
    if (!f || f.ended_at) {
      await tx.rollback();
      return;
    }
    await endFamilyIn(tx, f, "signed_out");
    await recordSecurityEventIn(tx, {
      action: "session.revoked",
      actorId: toPublicId("user", f.user_id),
      subjectId: toPublicId("user", f.user_id),
      details: { client: f.client, way: "refresh_token" },
    });
    await tx.commit();
    forgetLiveFamily(f.session_id);
  } catch (e) {
    await tx.rollback().catch(() => undefined);
    throw e;
  }
}

/** A translated /auth/* request: the session behind a rotated access JWT. */
export interface TranslatedSession {
  familyId: string;
  sessionId: string;
  userId: string;
  client: string;
  /** Better Auth's session token: used server-side for this one request, never answered. */
  sessionToken: string;
}

/**
 * The session a rotated access JWT stands for, for one /auth/* request: only a valid JWT with
 * `rot`, of a live family whose session is still the same person's, live and bound. Null for
 * anything else (an older app's JWT included: Better Auth answers it as it always did).
 */
export async function translatedSessionOf(jwt: string): Promise<TranslatedSession | null> {
  const claims = await verifyAccessJwt(jwt);
  if (!claims || claims.rot !== true || typeof claims.sid !== "string") return null;
  const row = await db.queryRow<{ family_id: string; token: string; client: string }>`
    SELECT f.id AS family_id, s.token, f.client
    FROM refresh_families f JOIN "session" s ON s.id = f.session_id
    WHERE f.session_id = ${claims.sid} AND f.user_id = ${claims.sub} AND s."userId" = ${claims.sub}
      AND f.ended_at IS NULL AND s."expiresAt" > now() AND s."refreshBound"`;
  if (!row) return null;
  return {
    familyId: row.family_id,
    sessionId: claims.sid,
    userId: claims.sub,
    client: row.client,
    sessionToken: row.token,
  };
}

/**
 * Better Auth re-issued the session during a translated request (it does when a second factor is
 * turned on): the family moves to the new session, which becomes bound in turn. Only a session of
 * the same person, created during this request, and only a family that is live or was ended by
 * that very re-issue (the old session's delete). Anything else: the new session is deleted, so no
 * unbound session token is ever left behind for a bearer client.
 */
export async function carryFamilyToReissued(
  t: TranslatedSession,
  newSessionToken: string,
  since: Date,
): Promise<boolean> {
  const tx = await db.begin();
  try {
    const moved = await tx.queryRow<{ id: string }>`
      UPDATE "session" SET "refreshBound" = true, "client" = ${t.client}
      WHERE token = ${newSessionToken} AND "userId" = ${t.userId} AND "createdAt" >= ${since}
      RETURNING id`;
    const carried = moved
      ? await tx.queryRow<{ id: string }>`
          UPDATE refresh_families
          SET session_id = ${moved.id}, ended_at = NULL, ended_reason = NULL
          WHERE id = ${t.familyId} AND user_id = ${t.userId}
            AND (ended_at IS NULL OR (ended_reason = 'session_ended' AND ended_at >= ${since}))
          RETURNING id`
      : null;
    if (!carried) {
      await tx.rollback();
      await db.exec`
        DELETE FROM "session" WHERE token = ${newSessionToken} AND "userId" = ${t.userId}`.catch(
        () => undefined,
      );
      forgetLiveFamily(t.sessionId);
      return false;
    }
    await tx.commit();
    forgetLiveFamily(t.sessionId);
    return true;
  } catch (e) {
    await tx.rollback().catch(() => undefined);
    throw e;
  }
}
