import { toPublicId, tryFromPublicId } from "@academorix/db";
import { normalizeEmail } from "@academorix/identity";
import { warn } from "encore.dev/log";
import type { Transaction } from "encore.dev/storage/sqldb";
import { support } from "~encore/clients";

import { forgetAccountClosed } from "./account-closed";
import { recordAccountChange } from "./account-change";
import {
  addressesAfter,
  aliasExpiry,
  closedAddress,
  combinedPersonas,
  combinedStatus,
  credentialPlan,
  type KeepEmail,
  type MergeAccountFacts,
  type MergeStatus,
} from "./account-merge-rule";
import { recordAccountAudit, type AccountAuditActor } from "../functions/audit-publish.function";
import { db } from "../../../database/database";
import { ssoOwnsAddress } from "./email-change-store";
import { accountMerged } from "../../../infra/topics";
import { forgetFactorAnswers } from "../services/factor-enforcement.service";
import { withUser } from "../services/membership-store.service";
import { recordSecurityEventIn } from "../../security/services/security-events-store.service";
import { revokeTokensBeforeIn } from "./token-revocation";
import { eraseSignInResidue } from "../../sign_in/actions/sign-in-residue.action";
import { forgetAllDevicesIn } from "./trusted-device-store";
import { UAE_PASS_PROVIDER_ID } from "../services/uae-pass.service";

/*
 * Duplicate accounts, link and merge (ACA-2777): what the database answers and the merge itself.
 * The rules and the threat model are in account-merge-rule.ts; the person's endpoints in
 * account-merge.ts, the Ops-assisted ones and the sweep in account-merge-ops.ts.
 *
 * `mergeFactsOf` reads one account's facts fresh (never from a request): its row, the Ops roster
 * (unreadable counts as an operator), an Oversight seat, single sign-on, recovery or an address
 * change in progress, a verified national identity, another unfinished merge.
 *
 * `runMerge` merges B into A in ONE transaction, with both account rows and the merge row locked:
 *
 *   memberships       per academy: B's row becomes A's, or (A already a member) A's row takes the
 *                     combined state and personas and B's row goes (account-merge-rule.ts);
 *   linked identities Google, Apple, UAE PASS (with its verification) move; B's password and
 *                     authenticator (and backup codes) move only when A has none, else are deleted;
 *   passkeys          move;
 *   sessions          every session of B ends (its refresh tokens with it) and its trusted devices go;
 *                     a support session where B is the operator ends too (ACA-3117): from the commit
 *                     on, the authHandler refuses a session whose operator or member account is
 *                     closed (auth.service.ts `supportAccessOf`), and support ends B's rows, audited;
 *   operator seat     never moves: the Ops roster stays on B, closed (account-merge-rule.ts);
 *   history           sign-in history and known devices move; security events stay as written;
 *   B                 closed: `merged_into` = A, its address renamed (`merged+usr_…@invalid…`), its
 *                     phone moved to A when A has none, else cleared; never signs in again
 *                     (account-deleted-check.ts) and its unused sign-in links and codes go;
 *   addresses         the chosen one is A's primary; the other is A's alias for 90 days
 *                     (`email_aliases`); aliases and earlier merges that pointed at B point at A;
 *   the fan-out       `identity.account-merged` (every academy B was a member of) is published before
 *                     the commit: a failed publish rolls the merge back, like the erasure.
 *
 * After the commit, best effort: both accounts' cached factor answers are forgotten, the kept
 * account is told at its primary address and at the alias (`merge.done`, its academies audited), and
 * the merged account's academies get their own `account.merged_away` line.
 */

/** One merge as the endpoints read it. */
export interface MergeRow {
  id: string;
  kind: "self" | "assisted";
  status: MergeStatus;
  kept_user_id: string;
  merged_user_id: string | null;
  keep_email: KeepEmail | null;
  requested_by: string;
  reason: string | null;
  proved_at: Date | null;
  approved_by: string | null;
  approved_at: Date | null;
  due_at: Date | null;
  expires_at: Date | null;
  ended_by: string | null;
  ended_at: Date | null;
  done_at: Date | null;
  created_at: Date;
}

export const MERGE_COLUMNS = `id::text AS id, kind, status, kept_user_id, merged_user_id, keep_email,
  requested_by, reason, proved_at, approved_by, approved_at, due_at, expires_at, ended_by, ended_at,
  done_at, created_at`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** One merge by id, or null (a malformed id reads as none). */
export async function mergeById(id: string): Promise<MergeRow | null> {
  if (!UUID.test(id)) return null;
  return db.rawQueryRow<MergeRow>(
    `SELECT ${MERGE_COLUMNS} FROM account_merges WHERE id = $1::uuid`,
    id,
  );
}

/** What `mergeFactsOf` reaches outside the database. Tests replace the roster only. */
export const mergeStorePorts = {
  roster: async (userId: string): Promise<boolean | "unknown"> => {
    try {
      return (await support.isOperator({ userId })).operator;
    } catch (e) {
      warn("account merge: roster unavailable; the account counts as an operator", {
        error: e instanceof Error ? e.name : "error",
      });
      return "unknown";
    }
  },
};

interface UserFacts {
  email: string;
  verified: boolean;
  erased: boolean;
  merged: boolean;
  deletion: boolean;
}

/** One account's facts (see the header); `exceptMerge` is the merge being checked. */
export async function mergeFactsOf(
  uuid: string,
  exceptMerge: string | null,
): Promise<MergeAccountFacts & { id: string; email: string | null }> {
  const id = toPublicId("user", uuid);
  const user = await db.queryRow<UserFacts>`
    SELECT email, "emailVerified" AS verified, erased_at IS NOT NULL AS erased,
           merged_into IS NOT NULL AS merged, deletion_requested_at IS NOT NULL AS deletion
    FROM "user" WHERE id = ${uuid}`;
  if (!user)
    return {
      id,
      email: null,
      exists: false,
      verified: false,
      erased: false,
      merged: false,
      deletionRequested: false,
      operator: false,
      authority: false,
      recoveryOpen: false,
      ssoOwned: false,
      nationalIds: [],
      openMerge: false,
    };
  const [operator, facts, staffReset, ssoAddress, national] = await Promise.all([
    mergeStorePorts.roster(id),
    db.queryRow<{ authority: boolean; recovery: boolean; sso: boolean; open: boolean }>`
      SELECT
        EXISTS (SELECT 1 FROM authority_members WHERE user_id = ${id}) AS authority,
        (EXISTS (SELECT 1 FROM operator_recovery_requests
                  WHERE user_id = ${uuid} AND status IN ('pending', 'approved'))
         OR EXISTS (SELECT 1 FROM operator_factor_reset_requests
                     WHERE target_user_id = ${uuid} AND status = 'pending')
         OR EXISTS (SELECT 1 FROM email_changes
                     WHERE user_id = ${uuid}
                       AND (status = 'pending' OR (status = 'confirmed' AND undo_until > now()))))
          AS recovery,
        (EXISTS (SELECT 1 FROM sso_identities WHERE user_id = ${id})
         OR EXISTS (SELECT 1 FROM scim_group_members WHERE user_id = ${id})) AS sso,
        EXISTS (SELECT 1 FROM account_merges
                 WHERE (kept_user_id = ${uuid} OR merged_user_id = ${uuid})
                   AND status IN ('awaiting_proof', 'proved', 'pending_approval', 'waiting')
                   AND (${exceptMerge}::uuid IS NULL OR id <> ${exceptMerge}::uuid)) AS open`,
    // A staff second-step reset window still open in any academy (ACA-2767): mid-recovery.
    withUser(id, async (em) => {
      const rows = await em.execute<{ open: boolean }[]>(
        `SELECT EXISTS (SELECT 1 FROM memberships
                         WHERE user_id = ?::uuid AND factor_reset_enrol_until > now()) AS open`,
        [uuid],
      );
      return rows[0]?.open === true;
    }),
    ssoOwnsAddress(user.email),
    db.rawQueryAll<{ uuid: string }>(
      `SELECT l.uuid FROM "account" a JOIN uae_pass_links l ON l.uuid = a."accountId"
        WHERE a."userId" = $1 AND a."providerId" = $2 AND l.level IN ('sop2', 'sop3')`,
      uuid,
      UAE_PASS_PROVIDER_ID,
    ),
  ]);
  return {
    id,
    email: user.email,
    exists: true,
    verified: user.verified,
    erased: user.erased,
    merged: user.merged,
    deletionRequested: user.deletion,
    operator,
    authority: facts?.authority === true,
    recoveryOpen: facts?.recovery === true || staffReset,
    ssoOwned: facts?.sso === true || ssoAddress,
    nationalIds: national.map((r) => r.uuid),
    openMerge: facts?.open === true,
  };
}

/** What moved, counts only (stored on the merge row and audited). */
export interface MergeCounts {
  memberships: number;
  membershipsCombined: number;
  identities: number;
  passkeys: number;
  passwordMoved: boolean;
  totpMoved: boolean;
  sessionsEnded: number;
  signInEvents: number;
}

interface MembershipFact {
  id: string;
  tenant_id: string;
  personas: string[] | null;
  status: string;
  last_active_at: Date | null;
}

async function count(tx: Transaction, sql: string, ...params: string[]): Promise<number> {
  const row = await tx.rawQueryRow<{ n: number }>(
    `WITH d AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM d`,
    ...params,
  );
  return row?.n ?? 0;
}

async function membershipsIn(tx: Transaction, userUuid: string): Promise<MembershipFact[]> {
  await tx.exec`SELECT set_config('app.tenant_id', '', true)`;
  await tx.exec`SELECT set_config('app.user_id', ${userUuid}, true)`;
  return tx.rawQueryAll<MembershipFact>(
    `SELECT id::text AS id, tenant_id::text AS tenant_id, personas, status, last_active_at
       FROM memberships WHERE user_id = $1::uuid`,
    userUuid,
  );
}

/** B's memberships become A's, academy by academy (see the header). The academies B was in. */
async function moveMemberships(
  tx: Transaction,
  kept: string,
  merged: string,
): Promise<{ tenants: string[]; moved: number; combined: number }> {
  const ofKept = new Map((await membershipsIn(tx, kept)).map((m) => [m.tenant_id, m]));
  const ofMerged = await membershipsIn(tx, merged);
  let moved = 0;
  let combined = 0;
  for (const m of ofMerged) {
    // Inside this academy only: both rows are visible and the write is checked against it.
    await tx.exec`SELECT set_config('app.user_id', '', true)`;
    await tx.exec`SELECT set_config('app.tenant_id', ${m.tenant_id}, true)`;
    const mine = ofKept.get(m.tenant_id);
    if (!mine) {
      moved += await count(
        tx,
        `UPDATE memberships SET user_id = $1::uuid
          WHERE tenant_id = $2::uuid AND id = $3::uuid AND user_id = $4::uuid`,
        kept,
        m.tenant_id,
        m.id,
        merged,
      );
      continue;
    }
    await tx.rawExec(
      `UPDATE memberships SET status = $1, personas = $2::text[],
              last_active_at = GREATEST(last_active_at, $3::timestamptz)
        WHERE tenant_id = $4::uuid AND id = $5::uuid`,
      combinedStatus(mine.status, m.status),
      combinedPersonas(mine.personas ?? [], m.personas ?? []),
      m.last_active_at,
      m.tenant_id,
      mine.id,
    );
    await tx.rawExec(
      `DELETE FROM memberships WHERE tenant_id = $1::uuid AND id = $2::uuid AND user_id = $3::uuid`,
      m.tenant_id,
      m.id,
      merged,
    );
    combined += 1;
  }
  await tx.exec`SELECT set_config('app.tenant_id', '', true)`;
  return { tenants: ofMerged.map((m) => m.tenant_id), moved, combined };
}

interface CredentialFacts {
  password: boolean;
  totp: boolean;
  codes: number;
  phone: string | null;
  phoneVerified: boolean | null;
}

async function credentialsOf(tx: Transaction, uuid: string): Promise<CredentialFacts> {
  const row = await tx.queryRow<CredentialFacts>`
    SELECT EXISTS (SELECT 1 FROM "account" WHERE "userId" = ${uuid} AND "providerId" = 'credential')
             AS password,
           COALESCE(u."twoFactorEnabled", false) AS totp,
           (SELECT count(*)::int FROM backup_codes b
             WHERE b.user_id = ${uuid} AND b.used_at IS NULL AND NOT b.pending) AS codes,
           u."phoneNumber" AS phone, u."phoneNumberVerified" AS "phoneVerified"
    FROM "user" u WHERE u.id = ${uuid}`;
  return row ?? { password: false, totp: false, codes: 0, phone: null, phoneVerified: null };
}

export interface MergeOutcome {
  ok: true;
  counts: MergeCounts;
  /** The academies B was a member of (public ids). */
  tenantIds: string[];
  primary: string;
  alias: string;
}

/** Why a merge did not run (the row is not in a state to run, or an account changed meanwhile). */
export type MergeNotRun = { ok: false; reason: "not_ready" | "closed" };

/**
 * Merge B into A (the header). `expect`: the state the merge must be in (`proved` for the person's
 * own, `waiting` for an assisted one past its 72 hours). Throws only for the database or the publish
 * (the transaction is rolled back and nothing has changed).
 */
export async function runMerge(
  mergeId: string,
  expect: MergeStatus,
  actor: AccountAuditActor,
): Promise<MergeOutcome | MergeNotRun> {
  const tx = await db.begin();
  let outcome: MergeOutcome;
  let kept = "";
  let merged = "";
  try {
    const m = await tx.rawQueryRow<MergeRow>(
      `SELECT ${MERGE_COLUMNS} FROM account_merges WHERE id = $1::uuid FOR UPDATE`,
      mergeId,
    );
    if (!m || m.status !== expect || !m.merged_user_id || !m.keep_email) {
      await tx.rollback();
      return { ok: false, reason: "not_ready" };
    }
    kept = m.kept_user_id;
    merged = m.merged_user_id;
    const keep = m.keep_email;
    // Both account rows, in a fixed order (no deadlock with a merge the other way round).
    const rows = await tx.rawQueryAll<{
      id: string;
      email: string;
      erased: boolean;
      closed: boolean;
      deletion: boolean;
    }>(
      `SELECT id, email, erased_at IS NOT NULL AS erased, merged_into IS NOT NULL AS closed,
              deletion_requested_at IS NOT NULL AS deletion
         FROM "user" WHERE id = ANY($1::text[]) ORDER BY id FOR UPDATE`,
      [kept, merged].sort(),
    );
    const a = rows.find((r) => r.id === kept);
    const b = rows.find((r) => r.id === merged);
    if (!a || !b || [a, b].some((r) => r.erased || r.closed || r.deletion)) {
      await tx.rollback();
      return { ok: false, reason: "closed" };
    }
    const keptId = toPublicId("user", kept);
    const mergedId = toPublicId("user", merged);

    const ms = await moveMemberships(tx, kept, merged);

    const ca = await credentialsOf(tx, kept);
    const cb = await credentialsOf(tx, merged);
    const plan = credentialPlan(ca, cb);
    // Linked identities (Google, Apple, UAE PASS and its verification, keyed by the account's id).
    const identities = await count(
      tx,
      `UPDATE "account" SET "userId" = $1, "updatedAt" = now()
        WHERE "userId" = $2 AND "providerId" <> 'credential'`,
      kept,
      merged,
    );
    if (plan.movePassword)
      await tx.exec`UPDATE "account" SET "userId" = ${kept}, "updatedAt" = now()
                    WHERE "userId" = ${merged} AND "providerId" = 'credential'`;
    else
      await tx.exec`DELETE FROM "account" WHERE "userId" = ${merged} AND "providerId" = 'credential'`;
    const passkeys = await count(
      tx,
      `UPDATE "passkey" SET "userId" = $1 WHERE "userId" = $2`,
      kept,
      merged,
    );
    if (plan.moveTotp) {
      await tx.exec`UPDATE "twoFactor" SET "userId" = ${kept} WHERE "userId" = ${merged}`;
      await tx.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${kept}`;
    } else await tx.exec`DELETE FROM "twoFactor" WHERE "userId" = ${merged}`;
    // Backup codes go with the second step they back: B's move when A has none unused of its own.
    if (ca.codes === 0 && cb.codes > 0)
      await tx.exec`UPDATE backup_codes SET user_id = ${kept} WHERE user_id = ${merged}`;
    else await tx.exec`DELETE FROM backup_codes WHERE user_id = ${merged}`;
    await tx.exec`DELETE FROM factor_lockouts WHERE user_id = ${merged}`;

    // B signs in nowhere any more: its sessions (refresh families end with them, migration 44) and
    // trusted devices go.
    // ACA-2919: B's stamp in this transaction, before its rows go (token-revocation.ts).
    await revokeTokensBeforeIn(tx, { userId: toPublicId("user", merged), cause: "account_merged" });
    const sessionsEnded = await count(tx, `DELETE FROM "session" WHERE "userId" = $1`, merged);
    await forgetAllDevicesIn(tx, merged);

    // History moves with the person; a device A already knows stays A's.
    const signInEvents = await count(
      tx,
      `UPDATE sign_in_events SET user_id = $1 WHERE user_id = $2`,
      kept,
      merged,
    );
    await tx.exec`
      UPDATE known_devices SET user_id = ${kept}
      WHERE user_id = ${merged}
        AND device_hash NOT IN (SELECT device_hash FROM known_devices WHERE user_id = ${kept})`;
    await tx.exec`DELETE FROM known_devices WHERE user_id = ${merged}`;

    // B closed. Its unused sign-in links and codes (by id, address or number) go first.
    await eraseSignInResidue(tx, { id: merged, email: b.email, phoneNumber: cb.phone });
    const movePhone = !ca.phone && !!cb.phone && cb.phoneVerified === true;
    await tx.exec`
      UPDATE "user"
      SET email = ${closedAddress(mergedId)}, "phoneNumber" = NULL, "phoneNumberVerified" = NULL,
          "twoFactorEnabled" = false, merged_into = ${kept}, merged_at = now(), "updatedAt" = now()
      WHERE id = ${merged}`;
    if (movePhone)
      await tx.exec`
        UPDATE "user" SET "phoneNumber" = ${cb.phone}, "phoneNumberVerified" = true, "updatedAt" = now()
        WHERE id = ${kept}`;
    const addresses = addressesAfter(keep, normalizeEmail(a.email), normalizeEmail(b.email));
    if (keep === "merged")
      await tx.exec`UPDATE "user" SET email = ${addresses.primary}, "updatedAt" = now() WHERE id = ${kept}`;
    // Anything that pointed at B points at A: an earlier merge into B, B's own aliases.
    await tx.exec`UPDATE "user" SET merged_into = ${kept} WHERE merged_into = ${merged} AND id <> ${merged}`;
    await tx.exec`UPDATE email_aliases SET user_id = ${kept} WHERE user_id = ${merged}`;
    const now = new Date();
    await tx.exec`
      INSERT INTO email_aliases (address, user_id, merge_id, expires_at)
      VALUES (${addresses.alias}, ${kept}, ${mergeId}::uuid, ${aliasExpiry(now)})
      ON CONFLICT (address) DO UPDATE
        SET user_id = EXCLUDED.user_id, merge_id = EXCLUDED.merge_id, expires_at = EXCLUDED.expires_at`;

    const counts: MergeCounts = {
      memberships: ms.moved,
      membershipsCombined: ms.combined,
      identities,
      passkeys,
      passwordMoved: plan.movePassword,
      totpMoved: plan.moveTotp,
      sessionsEnded,
      signInEvents,
    };
    await tx.exec`
      UPDATE account_merges SET status = 'done', done_at = now(), counts = ${JSON.stringify(counts)}::jsonb
      WHERE id = ${mergeId}::uuid`;
    for (const [actorId, subjectId, other] of [
      [keptId, keptId, mergedId],
      [keptId, mergedId, keptId],
    ] as const)
      await recordSecurityEventIn(tx, {
        action: "account_merge.done",
        actorId: "system" in actor ? null : actorId,
        subjectId,
        details: { merge: mergeId, other, kind: m.kind },
      });
    const tenantIds = ms.tenants.map((t) => toPublicId("tenant", t));
    // The fan-out, before the commit: a failed publish rolls the merge back (at-least-once).
    await accountMerged.publish({
      version: 1,
      mergeId,
      keptUserId: keptId,
      mergedUserId: mergedId,
      tenantIds,
      mergedAt: now.toISOString(),
    });
    await tx.commit();
    outcome = { ok: true, counts, tenantIds, primary: addresses.primary, alias: addresses.alias };
  } catch (e) {
    await tx.rollback().catch(() => undefined);
    throw e;
  }
  await tellMerged(mergeId, kept, merged, outcome, actor);
  return outcome;
}

/** After the commit, best effort (see the header). Never throws. */
async function tellMerged(
  mergeId: string,
  kept: string,
  merged: string,
  outcome: MergeOutcome,
  actor: AccountAuditActor,
): Promise<void> {
  const keptId = toPublicId("user", kept);
  const mergedId = toPublicId("user", merged);
  // ACA-3117: this instance sees B closed at once (others within account-closed.ts's 5 s), so a
  // support session of B, either side, is refused on its next request.
  forgetAccountClosed(merged);
  forgetFactorAnswers(keptId);
  forgetFactorAnswers(mergedId);
  await recordAccountChange({
    event: "merge.done",
    userUuid: kept,
    dedupe: mergeId,
    actor,
    previousEmail: outcome.alias,
    details: { merge: mergeId },
  });
  for (const tenantId of outcome.tenantIds)
    await recordAccountAudit(tenantId, actor, {
      action: "account.merged_away",
      userId: mergedId,
      event: "merge.done",
      dedupeKey: `account-merge:${mergeId}:${tenantId}:merged`,
    }).catch((e: unknown) =>
      warn("account merge: the merged account's audit line was not written", {
        error: e instanceof Error ? e.name : "error",
      }),
    );
}

/** The kept and merged accounts of a merge as public ids (null for one not named yet). */
export const mergeAccounts = (m: Pick<MergeRow, "kept_user_id" | "merged_user_id">) => ({
  kept: toPublicId("user", m.kept_user_id),
  merged: m.merged_user_id ? toPublicId("user", m.merged_user_id) : null,
});

/** An account's internal id from its public id, or null. */
export const accountUuidOf = (userId: string): string | null => tryFromPublicId("user", userId);

/** A masked address for a screen (`r•••@example.com`): never the whole address of another account. */
export function maskAddress(email: string): string {
  const e = normalizeEmail(email);
  const at = e.lastIndexOf("@");
  if (at < 1) return "•••";
  return `${e.slice(0, 1)}•••${e.slice(at)}`;
}

/** Aliases past their 90 days go (the daily sweep). */
export async function purgeExpiredAliases(): Promise<number> {
  const row = await db.queryRow<{ n: number }>`
    WITH d AS (DELETE FROM email_aliases WHERE expires_at <= now() RETURNING 1)
    SELECT count(*)::int AS n FROM d`;
  return row?.n ?? 0;
}
