import { fromPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";

import {
  mergeAcademies,
  moveAll,
  type MergedPair,
  type MoveCount,
} from "../../../../../service-kit/account-merge";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import {
  accountMerged,
  type AccountMergedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { IAM_MERGE_MOVES } from "./account-merge-moves";
import { bumpVersion } from "../services/grants.service";
import { getOrm } from "../../../database/orm";

/*
 * Account B merged into account A (`identity.account-merged`, ACA-2777): iam's part, academy by
 * academy (services/platform/service-kit/account-merge.ts; what moves and why: account-merge-moves.ts). Where a grant
 * moved, both accounts' grant versions are bumped in that academy, in the same transaction, so a
 * cached grant list (iam cache.ts, keyed by the version) is never served again. A's next request
 * reads A's grants with B's added. Academies: the message's (every academy B was a member of).
 * Idempotent: a redelivery finds no grant of B and bumps nothing. One audit line per academy that
 * changed (ids and counts).
 */

export async function mergeIn(
  em: EntityManager,
  pair: MergedPair,
  tenantUuid: string,
): Promise<MoveCount> {
  const moved = await moveAll(em, IAM_MERGE_MOVES, pair);
  if (moved.moved + moved.dropped > 0) {
    await bumpVersion(em, tenantUuid, pair.to.uuid);
    await bumpVersion(em, tenantUuid, pair.from.uuid);
  }
  return moved;
}

export async function onAccountMerged(
  msg: AccountMergedV1,
): Promise<{ tenants: number; rows: number }> {
  return mergeAcademies({
    service: "iam",
    orm: await getOrm(),
    msg,
    inAcademy: (em, pair, tenantId) => mergeIn(em, pair, fromPublicId("tenant", tenantId)),
    publish: (m) => auditRecorded.publish(m),
  });
}

export const _accountMerged = new Subscription(accountMerged, "iam-account-merged", {
  handler: async (msg) => {
    await onAccountMerged(msg);
  },
});
