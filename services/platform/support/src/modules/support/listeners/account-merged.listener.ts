import { withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { info } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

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
import { getOrm } from "../../../database/orm";
import { SUPPORT_GLOBAL_MOVES, SUPPORT_MERGE_MOVES } from "../functions/account-merge-moves";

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
 */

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
): Promise<{ tenants: number; rows: number }> {
  const pair = mergedPairOf(msg);
  if (!pair) return { tenants: 0, rows: 0 };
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
  return { tenants: done.tenants, rows: done.rows + rest.moved + rest.dropped };
}

export const _accountMerged = new Subscription(accountMerged, "support-account-merged", {
  handler: async (msg) => {
    await onAccountMerged(msg);
  },
});
