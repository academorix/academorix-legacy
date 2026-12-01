import { withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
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
import { TENANCY_GLOBAL_MOVES, TENANCY_MERGE_MOVES } from "./account-merge-moves";
import { getOrm } from "../../../database/orm";

/*
 * Account B merged into account A (`identity.account-merged`, ACA-2777): tenancy's part
 * (services/platform/service-kit/account-merge.ts; what moves and why: account-merge-moves.ts). The academies' rows
 * academy by academy; organization membership (global, ids only) once: where A and B are both in an
 * organization, A's row takes the higher role (owner, then admin, then viewer) and the wider reach
 * (every academy when either had it, or an owner), then B's goes. Idempotent; one audit line per
 * academy that changed (counts only).
 */

/** Organization membership (inside `withGlobal`). */
export async function mergeOrganizations(em: EntityManager, pair: MergedPair): Promise<MoveCount> {
  const rank = (col: string) =>
    `CASE ${col} WHEN 'owner' THEN 3 WHEN 'admin' THEN 2 WHEN 'viewer' THEN 1 ELSE 0 END`;
  const combined = await countRows(
    em,
    `UPDATE account_members a
        SET role = CASE WHEN ${rank("b.role")} > ${rank("a.role")} THEN b.role ELSE a.role END,
            academy_ids = CASE
              WHEN a.role = 'owner' OR b.role = 'owner' OR a.academy_ids IS NULL OR b.academy_ids IS NULL
                THEN NULL
              ELSE (SELECT array_agg(DISTINCT x ORDER BY x) FROM unnest(a.academy_ids || b.academy_ids) AS x)
            END,
            updated_at = now()
       FROM account_members b
      WHERE a.account_id = b.account_id AND a.user_id = ? AND b.user_id = ?`,
    [pair.to.id, pair.from.id],
  );
  const moved = await moveAll(em, TENANCY_GLOBAL_MOVES, pair);
  return { moved: moved.moved + combined, dropped: moved.dropped };
}

export async function onAccountMerged(
  msg: AccountMergedV1,
): Promise<{ tenants: number; rows: number }> {
  const pair = mergedPairOf(msg);
  if (!pair) return { tenants: 0, rows: 0 };
  const orm = await getOrm();
  const done = await mergeAcademies({
    service: "tenancy",
    orm,
    msg,
    moves: TENANCY_MERGE_MOVES,
    publish: (m) => auditRecorded.publish(m),
  });
  const orgs = await withGlobal(orm, (em) => mergeOrganizations(em, pair));
  return { tenants: done.tenants, rows: done.rows + orgs.moved + orgs.dropped };
}

export const _accountMerged = new Subscription(accountMerged, "tenancy-account-merged", {
  handler: async (msg) => {
    await onAccountMerged(msg);
  },
});
