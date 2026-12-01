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
import { COMMUNITY_MERGE_MOVES } from "./account-merge-moves";
import { getOrm } from "../../../database/orm";

/*
 * Account B merged into account A (`identity.account-merged`, ACA-2777): community's part, academy by
 * academy (services/platform/service-kit/account-merge.ts; what moves and why: account-merge-moves.ts). A block
 * between B and A is now A blocking A: it goes. Academies: the message's. Idempotent; one audit line
 * per academy that changed (counts only).
 */

export async function mergeIn(em: EntityManager, pair: MergedPair): Promise<MoveCount> {
  const moved = await moveAll(em, COMMUNITY_MERGE_MOVES, pair);
  const selfBlocks = await countRows(
    em,
    `DELETE FROM blocks WHERE ${TENANT_SCOPE} AND user_id = ?::uuid AND blocked_user_id = ?::uuid`,
    [pair.to.uuid, pair.to.uuid],
  );
  return { moved: moved.moved, dropped: moved.dropped + selfBlocks };
}

export async function onAccountMerged(
  msg: AccountMergedV1,
): Promise<{ tenants: number; rows: number }> {
  return mergeAcademies({
    service: "community",
    orm: await getOrm(),
    msg,
    inAcademy: mergeIn,
    publish: (m) => auditRecorded.publish(m),
  });
}

export const _accountMerged = new Subscription(accountMerged, "community-account-merged", {
  handler: async (msg) => {
    await onAccountMerged(msg);
  },
});
