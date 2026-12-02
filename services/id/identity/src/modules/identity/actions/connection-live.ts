import { fromPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { info } from "encore.dev/log";
import { config } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { caller } from "../../../../../../platform/service-kit/authz";
import { guard } from "../../../../../../platform/service-kit/errors";
import {
  judgeConnection,
  openedAtOf,
  sessionCheckOf,
  sessionFactOf,
  stampedSince,
  supportStands,
  type ConnectionFacts,
  type ConnectionRefusal,
} from "./connection-live-rule";
import { db } from "../../../database/database";
import { impersonationContextFresh } from "./impersonation.action";
import { membershipOf } from "../services/membership-store.service";
import { getOrm } from "../../../database/orm";
import { openSessionRef } from "./session-ref";
import { stampsFromRows } from "./token-revocation-rule";

/*
 * `identity.connectionLive` (ACA-2769, CTO 1 Dec): does the credential a long-lived socket opened
 * with still stand? Internal; called as the connection's member (the stream's AuthData rides
 * along) by site-sync's `/website/sync`, studio-sync's `/studio/sync/:boardId` and the Assistant's
 * `/assistant/chat`, before each write batch and at most every 60 s
 * (services/platform/service-kit/realtime/sync-socket.ts). The rule is connection-live-rule.ts; this file reads its
 * facts, fresh (no cache here: the 60 s window is the caller's, per connection). Nothing about the
 * connection comes from the request but the time it opened, which only ever narrows the answer.
 *
 * Support access (g2): a socket opened in an Impersonation Session reads its grant from the Support
 * Service UNCACHED (`impersonationContextFresh`, not the authHandler's 3 s cache, which is per
 * instance and cleared only on the instance that ended the session), within SUPPORT_READ_TIMEOUT_MS,
 * failing closed. An ended grant (revoked, expired, exited) answers "revoked" at once, without
 * waiting on the other facts, so a slow identity read can never turn it into an outage the guard
 * would ride out. Nothing pushes an end signal to open sockets (none of them listens for one): the
 * guard's next check, before the next write and at most 60 s after the last, is the bound.
 *
 * Switch: the platform flag `identity.socketRevocationCheck` (on in development and staging, OFF in
 * production until the test track's adversarial verify): off = nothing is read and every connection
 * is live (`checked: false`); a store that can't be read keeps its last good answer, else the check
 * runs. A fact that can't be read throws; the caller fails closed (`unavailable`).
 */

/** The platform flag that turns the check on (packages/academorix/api/src/core/flags.ts). */
export const SOCKET_REVOCATION_CHECK_FLAG = "identity.socketRevocationCheck";

/** How long one instance trusts its reading of the flag. */
const FLAG_CACHE_MS = 5_000;

export interface ConnectionLiveRequest {
  /** When the connection was admitted, epoch ms (the owning service's clock, never a client's). */
  openedAt: number;
}

export interface ConnectionLiveResponse {
  /** `revoked`: refuse the batch and close the socket with `signed_out`. */
  verdict: "live" | "revoked";
  /** Why it was refused (logs and tests); null while live. */
  reason: ConnectionRefusal | null;
  /** False while `identity.socketRevocationCheck` is off: nothing was checked. */
  checked: boolean;
}

let flagCache: { on: boolean; at: number } | null = null;
let lastGoodFlag: boolean | null = null;

/** Seams for tests: the flag reader, the clock and the Support Service read (uncached). */
export const connectionLiveGate = {
  flag: readSocketRevocationFlag,
  now: (): number => Date.now(),
  support: impersonationContextFresh,
};

/** The flag as this instance acts on it: the store's answer, else its last good one, else on. */
export async function readSocketRevocationFlag(): Promise<boolean> {
  const now = Date.now();
  if (flagCache && now >= flagCache.at && now - flagCache.at < FLAG_CACHE_MS) return flagCache.on;
  let on: boolean;
  try {
    const r = await config.platformCapabilityFlag({ key: SOCKET_REVOCATION_CHECK_FLAG });
    if (r.source === "store") {
      on = r.on;
      lastGoodFlag = r.on;
    } else on = lastGoodFlag ?? true;
  } catch {
    on = lastGoodFlag ?? true;
  }
  flagCache = { on, at: now };
  return on;
}

/** The facts the rule judges, read now. Throws when one can't be read. */
export async function connectionFactsOf(
  a: AuthData,
  openedAt: number | null,
  supportP: Promise<boolean | null> = supportStands(a, connectionLiveGate.support),
): Promise<ConnectionFacts> {
  const userUuid = fromPublicId("user", a.userID);
  const tenantUuid = a.tenantID ? tryFromPublicId("tenant", a.tenantID) : null;
  const apiKey = a.method === "api_key";
  // The session travels sealed (`sessionRef`, trace leak f1); only identity opens it. A handle
  // that does not open is refused; a credential with no session is judged by its other facts
  // (connection-live-rule.ts `sessionCheckOf`).
  const sessionCheck = sessionCheckOf(a, openSessionRef);
  const sessionId = sessionCheck.kind === "row" ? sessionCheck.sessionId : null;

  const accountP = db.queryRow<{ live: boolean }>`
    SELECT (deletion_requested_at IS NULL AND erased_at IS NULL AND merged_into IS NULL) AS live
      FROM "user" WHERE id = ${userUuid}`;
  // The session row, and its refresh family when the session was traded for one (ACA-2783): a
  // family that ended (sign-out, a reuse, idle) ends the JWTs minted from it.
  const sessionP = sessionId
    ? db.queryRow<{ createdAt: Date | string | null; familyLive: boolean }>`
        SELECT s."createdAt" AS "createdAt",
               (NOT COALESCE(s."refreshBound", false) OR EXISTS (
                  SELECT 1 FROM refresh_families f
                   WHERE f.session_id = s.id AND f.ended_at IS NULL)) AS "familyLive"
          FROM "session" s
         WHERE s.id = ${sessionId} AND s."userId" = ${userUuid} AND s."expiresAt" > now()`
    : Promise.resolve(undefined);
  const keyUuid = apiKey && a.apiKeyId ? tryFromPublicId("apiKey", a.apiKeyId) : null;
  const keyP =
    apiKey && keyUuid && tenantUuid
      ? (async () => {
          const rows = await withTenant(await getOrm(), a, (em) =>
            em.execute<{ created_at: Date | string | null }[]>(
              `SELECT created_at FROM api_keys
                WHERE id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())`,
              [keyUuid],
            ),
          );
          return rows[0] ?? null;
        })()
      : Promise.resolve(null);
  const memberP = a.tenantID ? membershipOf(a.userID, a.tenantID) : Promise.resolve(null);
  const stampsP = db.queryAll<{ scope: string; revokedBefore: Date }>`
    SELECT scope, revoked_before AS "revokedBefore"
      FROM token_revocations WHERE user_id = ${userUuid}`;

  const [account, session, key, member, support, stampRows] = await Promise.all([
    accountP,
    sessionP,
    keyP,
    memberP,
    supportP,
    stampsP,
  ]);

  const sessionLive = sessionFactOf(sessionCheck, session);
  // Issued: the key's or the session row's creation (as the authHandler judges them); a JWT's
  // `iat` is not in AuthData, so the time the socket opened stands in for it.
  const createdAt = apiKey ? key?.created_at : a.method === "jwt" ? null : session?.createdAt;
  const created = createdAt ? new Date(createdAt).getTime() : Number.NaN;
  const issuedAt = Number.isFinite(created) ? created : openedAt;

  return {
    account: account?.live === true,
    support,
    // A key credential with no key id or academy is refused, never waved through.
    key: apiKey ? !!key : null,
    session: sessionLive,
    stamped: stampedSince(stampsFromRows(stampRows), { apiKey, issuedAt, tenantUuid }),
    member: !!member,
  };
}

/** The endpoint's body (exported for tests, which call it with AuthData they built). */
export async function connectionLiveFor(
  a: AuthData,
  req: ConnectionLiveRequest,
): Promise<ConnectionLiveResponse> {
  if (!(await connectionLiveGate.flag())) return { verdict: "live", reason: null, checked: false };
  const openedAt = openedAtOf(req.openedAt, connectionLiveGate.now());
  // An ended grant is final the moment support says so: it never waits on (or fails with) the
  // other reads.
  const support = supportStands(a, connectionLiveGate.support);
  const judged = connectionFactsOf(a, openedAt, support).then(judgeConnection);
  judged.catch(() => undefined);
  const reason: ConnectionRefusal | null =
    (await support) === false ? "support_ended" : await judged;
  if (reason) {
    // Ids and the reason only: never a name, a token or an address.
    info("long-lived connection refused: credential no longer stands", {
      reason,
      method: a.method,
      tenant: a.tenantID,
    });
    return { verdict: "revoked", reason, checked: true };
  }
  return { verdict: "live", reason: null, checked: true };
}

export const connectionLive = api(
  { expose: false, auth: true, method: "POST", path: "/internal/identity/connection-live" },
  async (req: ConnectionLiveRequest): Promise<ConnectionLiveResponse> =>
    guard(async () => connectionLiveFor(caller(), req)),
);
