import type { EntityManager } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";

import {
  countRows,
  mergeAcademies,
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
import { COMMERCE_MERGE_MOVES } from "./account-merge-moves";
import { getOrm } from "../../../database/orm";

/*
 * Account B merged into account A (`identity.account-merged`, ACA-2777): commerce's part, academy by
 * academy (services/platform/service-kit/account-merge.ts; what moves: account-merge-moves.ts). The cards, in order:
 *
 *   1. B's provider customer on a payment account (`stripe_customers`, keyed by tenant, user and
 *      account) becomes A's where A has none on that account;
 *   2. B's saved cards (`payment_methods`) on an account where B no longer has a customer (it moved
 *      in step 1) become A's, never A's default (A chooses);
 *   3. what is left of B's (A already had a customer there) stays with B's closed account: no
 *      charge is ever made for a closed account, and nothing is deleted at the provider.
 *
 * No provider call is made. Academies: the message's (every academy B was a member of). Idempotent;
 * one audit line per academy that changed (counts only).
 */

export async function mergeIn(em: EntityManager, pair: MergedPair): Promise<MoveCount> {
  const customers = await countRows(
    em,
    `UPDATE stripe_customers b SET user_id = ?::uuid
      WHERE b.${TENANT_SCOPE} AND b.user_id = ?::uuid
        AND NOT EXISTS (SELECT 1 FROM stripe_customers a
                         WHERE a.tenant_id = b.tenant_id AND a.user_id = ?::uuid
                           AND a.account_ref = b.account_ref)`,
    [pair.to.uuid, pair.from.uuid, pair.to.uuid],
  );
  const cards = await countRows(
    em,
    `UPDATE payment_methods p SET user_id = ?::uuid, is_default = false
      WHERE p.${TENANT_SCOPE} AND p.user_id = ?::uuid
        AND NOT EXISTS (SELECT 1 FROM stripe_customers c
                         WHERE c.tenant_id = p.tenant_id AND c.user_id = ?::uuid
                           AND c.account_ref IS NOT DISTINCT FROM p.account_ref)`,
    [pair.to.uuid, pair.from.uuid, pair.from.uuid],
  );
  const moved = await moveAll(em, COMMERCE_MERGE_MOVES, pair);
  return { moved: moved.moved + customers + cards, dropped: moved.dropped };
}

export async function onAccountMerged(
  msg: AccountMergedV1,
): Promise<{ tenants: number; rows: number }> {
  return mergeAcademies({
    service: "commerce",
    orm: await getOrm(),
    msg,
    inAcademy: mergeIn,
    publish: (m) => auditRecorded.publish(m),
  });
}

export const _accountMerged = new Subscription(accountMerged, "commerce-account-merged", {
  handler: async (msg) => {
    await onAccountMerged(msg);
  },
});
