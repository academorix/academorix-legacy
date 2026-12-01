import { fromPublicId, tryFromPublicId } from "@academorix/db";
import { warn } from "encore.dev/log";
import type { Transaction } from "encore.dev/storage/sqldb";

import type { AuthMethod } from "../../../../../../platform/service-kit/auth-data";
import { coded } from "../../../../../../platform/service-kit/errors";
import { db } from "../../../database/database";
import {
  recordSecurityEvent,
  recordSecurityEventIn,
} from "../../security/services/security-events-store.service";
import { noteStaleRead, tokenRevocationCheckEnforced } from "./token-revocation-switch";
import {
  ACADEMY_CAUSES,
  EVERY_ACADEMY,
  RevocationCache,
  revokedEverywhere,
  STALE_MAX_MS,
  revokedInAcademy,
  stampsFromRows,
  type RevocationCause,
  type RevocationStamps,
} from "./token-revocation-rule";

/*
 * The one "ended sessions are dead within five seconds" mechanism (ACA-2919; ACA-2773 removal uses
 * it too). The rule is token-revocation-rule.ts; this file reads and writes its inputs.
 *
 *   stamps    `token_revocations` (migration 57): per member, a revoked-before time for every
 *             academy (scope `*`) and per academy (scope = tenant uuid). `revokeTokensBefore` is the
 *             only writer; a stamp only ever moves forward (GREATEST).
 *   session   a JWT names the session it was minted from (claim `sid`); that session must still be
 *             live, so "Sign out other devices", "Sign out" on one device and every DELETE of a
 *             session row end the JWTs minted from it too. A session cookie or session bearer
 *             token is already looked up on every request (Better Auth, no cookie cache).
 *   cache     both are kept in this instance's memory for at most 5 s (REVOCATION_TTL_MS); the
 *             writer drops its own instance's entry at once, the others see it within 5 s.
 *   fails     closed: a stamp or a session that can't be read refuses the request
 *             (`identity_session_ended`), and nothing is cached. Stale-while-error (CTO FIG-88): an
 *             instance may answer from its last good read for at most 5 minutes while reads
 *             fail, with a log line carrying the `identity_token_revocation_stale_reads` metric
 *             each time (encore.dev/metrics can't be compiled under this repo's tsconfig); then it
 *             fails closed.
 *   switch    the platform flag `identity.tokenRevocationCheck` (token-revocation-switch.ts): on in
 *             development and staging, OFF in production until the test track's adversarial
 *             verify; once on, it goes off only through the Ops incident pause, which ends by
 *             itself after 60 minutes. The stamps are written whatever the switch says.
 *   exempt    an Impersonation Session follows support access's own rule (auth.ts
 *             supportAccessOf: refused within 3 s of its grant ending), never this one.
 *
 * Tenant: the academy checked is the one the credential names (session `activeTenantId`, JWT
 * claim, API key) and the one the request resolved to in AuthData; never a client value alone.
 */

const loadStamps = async (userUuid: string): Promise<RevocationStamps> =>
  stampsFromRows(
    await db.queryAll<{ scope: string; revokedBefore: Date }>`
      SELECT scope, revoked_before AS "revokedBefore"
        FROM token_revocations WHERE user_id = ${userUuid}`,
  );

const loadSessionLive = async (key: string): Promise<boolean> => {
  const [userUuid, sessionId] = JSON.parse(key) as [string, string];
  const row = await db.queryRow<{ live: boolean }>`
    SELECT EXISTS (
      SELECT 1 FROM "session"
       WHERE id = ${sessionId} AND "userId" = ${userUuid} AND "expiresAt" > now()
    ) AS live`;
  return row?.live === true;
};

/**
 * Each failed read answered from the last good one (stale-while-error): one log line carrying the
 * metric's name (`identity_token_revocation_stale_reads`, counted from the logs) and this
 * instance's running count, which Ops also reads from the switch's state. Which cache, never a key.
 */
const staleLogged = (read: "stamps" | "session") => (_key: string, ageMs: number) => {
  warn("token revocation unreadable; answered from the last good read", {
    metric: "identity_token_revocation_stale_reads",
    read,
    ageSeconds: Math.round(ageMs / 1000),
    count: noteStaleRead(read),
  });
};

const stampCache = new RevocationCache<RevocationStamps>(loadStamps, {
  staleMs: STALE_MAX_MS,
  onStale: staleLogged("stamps"),
});
const sessionCache = new RevocationCache<boolean>(loadSessionLive, {
  staleMs: STALE_MAX_MS,
  onStale: staleLogged("session"),
});

const ENDED = "the session ended; sign in again";
const ended = () => coded.unauthenticated("identity_session_ended", ENDED);

/** What the authHandler knows about the credential it was shown (auth.ts `Identified`). */
export interface PresentedCredential {
  method: AuthMethod;
  userUuid: string;
  /** When it was issued, epoch ms (token-revocation-rule.ts `issuedAtOf`); null = unknown. */
  issuedAt?: number | null;
  /** The session it is, or (a JWT) was minted from. */
  sessionID: string | null;
  impersonationId?: string | null;
}

/**
 * The authHandler's check before anything else is resolved: refuses (`identity_session_ended`) a
 * credential issued before the member's every-academy stamp, a JWT whose session ended, and any
 * credential while either can't be read (past the stale window). Answers the stamps for
 * `assertLiveInAcademy`, or null for an Impersonation Session (its own rule) and while the switch
 * is off.
 */
export async function checkCredentialLive(
  c: PresentedCredential,
): Promise<RevocationStamps | null> {
  if (c.impersonationId) return null;
  // The switch (identity.tokenRevocationCheck, an incident pause): off = the check is not run.
  if (!(await tokenRevocationCheckEnforced())) return null;
  let stamps: RevocationStamps;
  let live: boolean;
  try {
    [stamps, live] = await Promise.all([
      stampCache.get(c.userUuid),
      c.method === "jwt" && c.sessionID
        ? sessionCache.get(JSON.stringify([c.userUuid, c.sessionID]))
        : Promise.resolve(true),
    ]);
  } catch (e) {
    warn("token revocation unreadable; the credential is refused", {
      error: e instanceof Error ? e.name : "error",
    });
    throw ended();
  }
  if (!live) throw ended();
  // An API key belongs to its academy, not to a sign-in: only an academy's stamp reaches it.
  if (c.method !== "api_key" && revokedEverywhere(stamps, c.issuedAt ?? null)) throw ended();
  return stamps;
}

/**
 * The academy half: refuses a credential issued before a stamp of an academy it names or the
 * request resolved to (public tenant ids). Another academy's stamp never decides.
 */
export function assertLiveInAcademy(
  stamps: RevocationStamps | null,
  issuedAt: number | null | undefined,
  tenantIds: readonly (string | null | undefined)[],
): void {
  if (!stamps || stamps.tenants.size === 0) return;
  for (const t of new Set(tenantIds)) {
    const uuid = t ? tryFromPublicId("tenant", t) : null;
    if (uuid && revokedInAcademy(stamps, issuedAt ?? null, uuid)) throw ended();
  }
}

export interface RevokeTokensInput {
  /** The member (public id): the verified caller, or the person a server-side decision is about. */
  userId: string;
  cause: RevocationCause;
  /** The academy (public id) for `removed`, `left` and `deprovisioned`; none for every other cause. */
  tenantId?: string | null;
  /** Who did it (public id), when not the member themself. */
  actorId?: string | null;
  now?: number;
}

/** The stamp a revocation writes: the member, its scope and its time (shared by both writers). */
function stampOf(input: RevokeTokensInput): {
  userUuid: string;
  scope: string;
  at: Date;
  academy: boolean;
} {
  const academy = ACADEMY_CAUSES.has(input.cause);
  if (academy !== Boolean(input.tenantId))
    throw new Error(
      "revokeTokensBefore: removed, left and deprovisioned name one academy; other causes none",
    );
  return {
    userUuid: fromPublicId("user", input.userId),
    scope: academy ? fromPublicId("tenant", input.tenantId as string) : EVERY_ACADEMY,
    at: new Date(input.now ?? Date.now()),
    academy,
  };
}

/** The `session.revoked` event of one stamp: ids and words only. */
function revokedEvent(input: RevokeTokensInput, academy: boolean) {
  return {
    action: "session.revoked" as const,
    actorId: input.actorId ?? input.userId,
    subjectId: input.userId,
    realm: academy ? { kind: "academy", id: input.tenantId as string } : null,
    details: { via: "revoked_before", cause: input.cause, scope: academy ? "academy" : "all" },
  };
}

/**
 * Move the member's stamp forward: every credential issued before now is refused, in every
 * academy or (`removed`, `left`, `deprovisioned`) in the one named, within 5 s on every instance.
 * Call it BEFORE the sessions are deleted, so a failure half-way leaves them dead, not alive. It
 * throws when the stamp can't be written: a revocation that silently did not happen is worse.
 * Recorded as `session.revoked` with ids and words only. Inside a transaction that already holds
 * the member's "user" row (FOR UPDATE), use `revokeTokensBeforeIn`: this one writes on its own
 * connection and would wait on that lock (the stamp's foreign key).
 */
export async function revokeTokensBefore(input: RevokeTokensInput): Promise<void> {
  const { userUuid, scope, at, academy } = stampOf(input);
  await db.exec`
    INSERT INTO token_revocations (user_id, scope, revoked_before, cause)
    VALUES (${userUuid}, ${scope}, ${at}, ${input.cause})
    ON CONFLICT (user_id, scope) DO UPDATE
      SET revoked_before = GREATEST(token_revocations.revoked_before, EXCLUDED.revoked_before),
          cause = EXCLUDED.cause,
          updated_at = now()`;
  stampCache.forget(userUuid);
  await recordSecurityEvent(revokedEvent(input, academy));
}

/**
 * The same stamp written INSIDE the caller's transaction, with its security event: for a path that
 * ends the member's sessions in that transaction (a factor reset, a recovery, a merge, an address
 * change). The stamp and the deleted rows commit together or not at all. This instance forgets
 * its cached stamps now; a read between here and the commit sees the old stamp for at most 5 s.
 */
export async function revokeTokensBeforeIn(
  tx: Transaction,
  input: RevokeTokensInput,
): Promise<void> {
  const { userUuid, scope, at, academy } = stampOf(input);
  await tx.exec`
    INSERT INTO token_revocations (user_id, scope, revoked_before, cause)
    VALUES (${userUuid}, ${scope}, ${at}, ${input.cause})
    ON CONFLICT (user_id, scope) DO UPDATE
      SET revoked_before = GREATEST(token_revocations.revoked_before, EXCLUDED.revoked_before),
          cause = EXCLUDED.cause,
          updated_at = now()`;
  stampCache.forget(userUuid);
  await recordSecurityEventIn(tx, revokedEvent(input, academy));
}

/** Test seam: forget this instance's cached stamps and session answers. */
export function forgetTokenRevocations(): void {
  stampCache.forget();
  sessionCache.forget();
}
