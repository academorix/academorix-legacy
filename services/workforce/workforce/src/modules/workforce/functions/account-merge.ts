import { withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";

import {
  countRows,
  mergeAcademies,
  mergedPairOf,
  moveAll,
  TENANT_SCOPE,
  type MergedPair,
  type MoveCount,
} from "../../../../../../platform/service-kit/account-merge";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import {
  accountMerged,
  type AccountMergedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { WORKFORCE_MERGE_MOVES } from "./account-merge-moves";
import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";

/*
 * Account B merged into account A (`identity.account-merged`, ACA-2777): workforce's part, academy
 * by academy (services/platform/service-kit/account-merge.ts; what moves: account-merge-moves.ts). After the moves, a
 * swap still open between B and A is now A with A: cancelled. Academies: the message's and
 * `workforce_tenants_of_user` (migration 1). Idempotent; one audit line per academy that changed.
 */

export async function mergeIn(em: EntityManager, pair: MergedPair): Promise<MoveCount> {
  const moved = await moveAll(em, WORKFORCE_MERGE_MOVES, pair);
  const selfSwaps = await countRows(
    em,
    `UPDATE workforce_swaps SET state = 'cancelled', updated_at = now()
      WHERE ${TENANT_SCOPE} AND state IN ('asked', 'accepted')
        AND from_staff_id = ?::uuid AND to_staff_id = ?::uuid`,
    [pair.to.uuid, pair.to.uuid],
  );
  return { moved: moved.moved + selfSwaps, dropped: moved.dropped };
}

export async function onAccountMerged(
  msg: AccountMergedV1,
): Promise<{ tenants: number; rows: number }> {
  const pair = mergedPairOf(msg);
  if (!pair) return { tenants: 0, rows: 0 };
  const orm = await getOrm();
  const found = await withGlobal(orm, (em) =>
    em.execute<{ t: string }[]>(`SELECT workforce_tenants_of_user(?::uuid) AS t`, [pair.from.uuid]),
  );
  return mergeAcademies({
    service: "workforce",
    orm,
    msg,
    found: found.map((f) => f.t),
    inAcademy: mergeIn,
    publish: (m) => auditRecorded.publish(m),
  });
}

export const _accountMerged = new Subscription(accountMerged, "workforce-account-merged", {
  handler: async (msg) => {
    await onAccountMerged(msg);
  },
});
