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
import { PEOPLE_GLOBAL_MOVES, PEOPLE_MERGE_MOVES } from "./account-merge-moves";
import { getOrm } from "../../../database/orm";

/*
 * Account B merged into account A (`identity.account-merged`, ACA-2777): people's part, academy by
 * academy (services/platform/service-kit/account-merge.ts). What moves and what stays: account-merge-moves.ts. Beyond
 * the plain moves:
 *
 *   COMBINED  where A and B both guard the same child, the one link left is A's, keeping the best of
 *             both: primary if either was (with its place in the call order), able to pick up if either
 *             was, parental authority if either had it, active if either was; A's consent decisions
 *             and A's contact copy stand;
 *   REWRITTEN the guardian named on a registration (`registrations.guardian.userId`);
 *   DROPPED   a guardian link of A to an athlete whose own login is now A: nobody guards themself.
 *
 * The academies: people's own `people_tenants_of_user` (migration 19) and the ones the message names.
 * The invite inbox (global, ids only) moves once. Idempotent: a redelivery finds nothing of B. One
 * audit line per academy where something changed (ids and counts), published before the commit.
 */

/** One academy (inside `withTenant`). */
export async function mergeIn(em: EntityManager, pair: MergedPair): Promise<MoveCount> {
  // Where both guard the same child, A's link takes the best of both before B's goes.
  const combined = await countRows(
    em,
    `UPDATE guardian_links a
        SET is_primary = a.is_primary OR b.is_primary,
            contact_order = CASE WHEN b.is_primary AND NOT a.is_primary THEN b.contact_order
                                 ELSE a.contact_order END,
            can_pick_up = a.can_pick_up OR b.can_pick_up,
            parental_authority = a.parental_authority OR b.parental_authority,
            status = CASE WHEN a.status <> 'active' AND b.status = 'active' THEN 'active'
                          ELSE a.status END,
            updated_at = now()
       FROM guardian_links b
      WHERE a.${TENANT_SCOPE} AND b.tenant_id = a.tenant_id AND b.athlete_id = a.athlete_id
        AND a.user_id = ?::uuid AND b.user_id = ?::uuid`,
    [pair.to.uuid, pair.from.uuid],
  );
  const moved = await moveAll(em, PEOPLE_MERGE_MOVES, pair);
  const registrations = await countRows(
    em,
    `UPDATE registrations SET guardian = jsonb_set(guardian, '{userId}', to_jsonb(?::text))
      WHERE ${TENANT_SCOPE} AND guardian->>'userId' = ?`,
    [pair.to.id, pair.from.id],
  );
  // Nobody guards themself: a link of A to an athlete whose own login is A goes.
  const selfLinks = await countRows(
    em,
    `DELETE FROM guardian_links gl USING athletes a
      WHERE gl.${TENANT_SCOPE} AND a.tenant_id = gl.tenant_id AND a.id = gl.athlete_id
        AND a.user_id = ?::uuid AND gl.user_id = ?::uuid`,
    [pair.to.uuid, pair.to.uuid],
  );
  return {
    moved: moved.moved + registrations + combined,
    dropped: moved.dropped + selfLinks,
  };
}

export async function onAccountMerged(
  msg: AccountMergedV1,
): Promise<{ tenants: number; rows: number }> {
  const pair = mergedPairOf(msg);
  if (!pair) return { tenants: 0, rows: 0 };
  const orm = await getOrm();
  const found = await withGlobal(orm, (em) =>
    em.execute<{ t: string }[]>(`SELECT people_tenants_of_user(?::uuid, ?) AS t`, [
      pair.from.uuid,
      pair.from.id,
    ]),
  );
  const done = await mergeAcademies({
    service: "people",
    orm,
    msg,
    found: found.map((f) => f.t),
    inAcademy: mergeIn,
    publish: (m) => auditRecorded.publish(m),
  });
  // The invite inbox is global (ids only): which academy holds an invite for which user.
  const inbox = await withGlobal(orm, (em) => moveAll(em, PEOPLE_GLOBAL_MOVES, pair));
  return { tenants: done.tenants, rows: done.rows + inbox.moved };
}

export const _accountMerged = new Subscription(accountMerged, "people-account-merged", {
  handler: async (msg) => {
    await onAccountMerged(msg);
  },
});
