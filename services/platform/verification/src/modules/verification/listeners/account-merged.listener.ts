import { withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";

import { mergeAcademies, mergedPairOf } from "../../../../../service-kit/account-merge";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import {
  accountMerged,
  type AccountMergedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { getOrm } from "../../../database/orm";
import { VERIFICATION_MERGE_MOVES } from "../functions/account-merge-moves";

/*
 * Account B merged into account A (`identity.account-merged`, ACA-3034 following ACA-2777):
 * verification's part, academy by academy (services/platform/service-kit/account-merge.ts; what
 * moves and why: ../functions/account-merge-moves.ts). Every table of the service is tenant-owned
 * (the webhook ledger carries no user), so there is no global step. Verification has no
 * `*_tenants_of_user` function, so the academies are those the message names plus those where B is a
 * case subject, a consenter, a party or the sender of a requirement, found once under the
 * migration-bypass clause (ids only). Idempotent; one audit line per academy where something changed
 * (ids and counts, never a document, a reason or a name).
 */

/** Academies where verification keeps something of B (uuids), read under the bypass clause. */
export async function tenantsHoldingUser(em: EntityManager, uuid: string): Promise<string[]> {
  await em.execute("select set_config('app.bypass_rls', 'on', true)");
  const rows = await em.execute<{ t: string }[]>(
    `SELECT tenant_id::text AS t FROM verification_cases WHERE subject_user_id = ?::uuid
     UNION SELECT tenant_id::text FROM verification_consents WHERE subject_user_id = ?::uuid
     UNION SELECT tenant_id::text FROM verification_parties WHERE subject_user_id = ?::uuid
     UNION SELECT tenant_id::text FROM requirements WHERE sent_by = ?::uuid`,
    [uuid, uuid, uuid, uuid],
  );
  return rows.map((r) => r.t);
}

export async function onAccountMerged(
  msg: AccountMergedV1,
): Promise<{ tenants: number; rows: number }> {
  const pair = mergedPairOf(msg);
  if (!pair) return { tenants: 0, rows: 0 };
  const orm = await getOrm();
  const found = await withGlobal(orm, (em) => tenantsHoldingUser(em, pair.from.uuid));
  return mergeAcademies({
    service: "verification",
    orm,
    msg,
    found,
    moves: VERIFICATION_MERGE_MOVES,
    publish: (m) => auditRecorded.publish(m),
  });
}

export const _accountMerged = new Subscription(accountMerged, "verification-account-merged", {
  handler: async (msg) => {
    await onAccountMerged(msg);
  },
});
