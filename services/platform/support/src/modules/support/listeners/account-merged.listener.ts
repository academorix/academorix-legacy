import { withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { info, warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { identity } from "~encore/clients";

import {
  countRows,
  mergeAcademies,
  mergedPairOf,
  moveAll,
  type MergedPair,
  type MoveCount,
} from "../../../../../service-kit/account-merge";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import {
  accountMerged,
  type AccountMergedV1,
} from "../../../../../../id/identity/src/infra/topics";
import {
  ImpersonationSessionRow,
  type ImpersonationSessionEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { SUPPORT_GLOBAL_MOVES, SUPPORT_MERGE_MOVES } from "../functions/account-merge-moves";
import {
  MERGE_SESSION_ACTOR,
  MERGE_SESSION_END_REASON,
  mergedSessionAuditInput,
  mergedSideOf,
} from "../functions/account-merge-sessions";
import { recordSystemAudit } from "../functions/audit-publish.function";
import { accountGrant, endSessionRows } from "../services/store.service";

/*
 * Account B merged into account A (`identity.account-merged`, ACA-3034 following ACA-2777): support's
 * part, academy by academy (services/platform/service-kit/account-merge.ts; what moves and why:
 * ../functions/account-merge-moves.ts). Support has no `*_tenants_of_user` function, so the academies
 * are those the message names plus those where B holds a ticket, a grant, a file sent into a case or
 * an app request, found once under the migration-bypass clause (ids only).
 *
 * Beyond the academy rows: B's account-scope grants (global, ids only) and any app request of B left
 * without an academy move once, outside the academies. Idempotent: a redelivery finds nothing of B and
 * changes nothing. One audit line per academy where something changed (ids and counts, never a
 * message, a reason or an address); the global part logs counts only.
 *
 * First of all (ACA-3117), B's open Impersonation Sessions end, whichever side B is on (the member
 * accessed or the operator accessing), each audited as `support_session.ended`
 * (../functions/account-merge-sessions.ts). The kept account's sessions are never touched.
 */

/** identity.endImpersonation takes at most this many ids per call. */
const END_BATCH = 500;

/** B's active Impersonation Sessions, as the member accessed or as the operator accessing. */
async function openSessionsOf(userId: string): Promise<ImpersonationSessionEntity[]> {
  const orm = await getOrm();
  const [asMember, asOperator] = await withGlobal(orm, async (em) => [
    await em.find(ImpersonationSessionRow, { memberUserId: userId as never, status: "active" }),
    await em.find(ImpersonationSessionRow, { operatorUserId: userId as never, status: "active" }),
  ]);
  const byId = new Map<string, ImpersonationSessionEntity>();
  for (const s of [...asMember, ...asOperator]) byId.set(s.id as string, s);
  return [...byId.values()];
}

/** The academy a session's audit line goes to: its own, or the one its account grant came from. */
async function sessionAcademy(
  s: ImpersonationSessionEntity,
): Promise<{ tenantId: string; scopePath: string } | null> {
  if (s.tenantId && s.rootPath) return { tenantId: s.tenantId as string, scopePath: s.rootPath };
  if (s.grantKind !== "account") return null;
  const g = await accountGrant(s.grantId as string);
  return g?.tenantId && g.rootPath ? { tenantId: g.tenantId, scopePath: g.rootPath } : null;
}

/**
 * ACA-3117: end every open Impersonation Session of the merged account B at once (rows ended with
 * `account_merged`, their Better Auth sessions deleted), each audited. The audit lines go first: a
 * failed publish throws before any row ends, so Pub/Sub redelivers the whole step (each line's
 * dedupe key is stable per session and merge). Idempotent: a redelivery finds no open session of B.
 *
 * @returns How many sessions ended.
 */
export async function endMergedSessions(pair: MergedPair, mergeId: string): Promise<number> {
  const open = await openSessionsOf(pair.from.id);
  if (open.length === 0) return 0;
  for (const s of open) {
    const side = mergedSideOf(
      { memberUserId: s.memberUserId as string, operatorUserId: s.operatorUserId as string },
      pair.from.id,
    );
    const where = side ? await sessionAcademy(s) : null;
    if (!side || !where) continue;
    await recordSystemAudit(
      where.tenantId,
      MERGE_SESSION_ACTOR,
      mergedSessionAuditInput(
        { sessionId: s.id as string, grantId: s.grantId as string, side },
        where.scopePath,
        mergeId,
      ),
    );
  }
  const ids = open.map((s) => s.id as string);
  await endSessionRows(ids, MERGE_SESSION_END_REASON);
  for (let i = 0; i < ids.length; i += END_BATCH) {
    try {
      await identity.endImpersonation({ impersonationIds: ids.slice(i, i + END_BATCH) });
    } catch (e) {
      // Enforced anyway: the authHandler refuses an ended row, and a closed account (auth.service.ts).
      warn("support: merged account's sessions not deleted; refused on next request", {
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return ids.length;
}

/** Academies where support keeps something of B (public ids or uuids), read under the bypass clause. */
export async function tenantsHoldingUser(em: EntityManager, uuid: string): Promise<string[]> {
  await em.execute("select set_config('app.bypass_rls', 'on', true)");
  const rows = await em.execute<{ t: string }[]>(
    `SELECT tenant_id::text AS t FROM support_tickets WHERE user_id = ?::uuid
     UNION SELECT tenant_id::text FROM support_grants
            WHERE grantor_user_id = ?::uuid OR impersonated_user_id = ?::uuid
     UNION SELECT tenant_id::text FROM support_file_requests WHERE sent_by = ?::uuid
     UNION SELECT tenant_id::text FROM app_requests
            WHERE user_id = ?::uuid AND tenant_id IS NOT NULL`,
    [uuid, uuid, uuid, uuid, uuid],
  );
  return rows.map((r) => r.t);
}

/** One academy (inside `withTenant`). */
export async function mergeIn(em: EntityManager, pair: MergedPair): Promise<MoveCount> {
  return moveAll(em, SUPPORT_MERGE_MOVES, pair);
}

/** Outside the academies (inside `withGlobal` with the bypass clause on): account grants, unattached requests. */
export async function mergeGlobal(em: EntityManager, pair: MergedPair): Promise<MoveCount> {
  const grants = await moveAll(em, SUPPORT_GLOBAL_MOVES, pair);
  const requests = await countRows(
    em,
    `UPDATE app_requests SET user_id = ?::uuid WHERE tenant_id IS NULL AND user_id = ?::uuid`,
    [pair.to.uuid, pair.from.uuid],
  );
  return { moved: grants.moved + requests, dropped: grants.dropped };
}

export async function onAccountMerged(
  msg: AccountMergedV1,
): Promise<{ tenants: number; rows: number; sessionsEnded: number }> {
  const pair = mergedPairOf(msg);
  if (!pair) return { tenants: 0, rows: 0, sessionsEnded: 0 };
  const sessionsEnded = await endMergedSessions(pair, msg.mergeId);
  if (sessionsEnded > 0) info("support: account merge ended sessions", { sessionsEnded });
  const orm = await getOrm();
  const found = await withGlobal(orm, (em) => tenantsHoldingUser(em, pair.from.uuid));
  const done = await mergeAcademies({
    service: "support",
    orm,
    msg,
    found,
    inAcademy: mergeIn,
    publish: (m) => auditRecorded.publish(m),
  });
  const rest = await withGlobal(orm, async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return mergeGlobal(em, pair);
  });
  if (rest.moved + rest.dropped > 0)
    info("support: account merge moved global rows", { moved: rest.moved, dropped: rest.dropped });
  return {
    tenants: done.tenants,
    rows: done.rows + rest.moved + rest.dropped,
    sessionsEnded,
  };
}

export const _accountMerged = new Subscription(accountMerged, "support-account-merged", {
  handler: async (msg) => {
    await onAccountMerged(msg);
  },
});
