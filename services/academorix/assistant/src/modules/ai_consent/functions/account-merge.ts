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
import { ASSISTANT_MERGE_MOVES } from "./account-merge-moves";
import { getOrm } from "../../../database/orm";

/*
 * Account B merged into account A (`identity.account-merged`, ACA-2777): assistant's part, academy by
 * academy (services/platform/service-kit/account-merge.ts; what moves and why: account-merge-moves.ts). B's connector
 * grants are deleted, never moved. Academies: the message's. Idempotent; one audit line per academy
 * that changed (counts only).
 */

export async function mergeIn(em: EntityManager, pair: MergedPair): Promise<MoveCount> {
  const moved = await moveAll(em, ASSISTANT_MERGE_MOVES, pair);
  const grants = await countRows(
    em,
    `DELETE FROM assistant_connector_grants WHERE ${TENANT_SCOPE} AND user_id = ?::uuid`,
    [pair.from.uuid],
  );
  return { moved: moved.moved, dropped: moved.dropped + grants };
}

export async function onAccountMerged(
  msg: AccountMergedV1,
): Promise<{ tenants: number; rows: number }> {
  return mergeAcademies({
    service: "assistant",
    orm: await getOrm(),
    msg,
    inAcademy: mergeIn,
    publish: (m) => auditRecorded.publish(m),
  });
}

export const _accountMerged = new Subscription(accountMerged, "assistant-account-merged", {
  handler: async (msg) => {
    await onAccountMerged(msg);
  },
});
