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
import { STANDARD_CONFIRM_CAUSES } from "./guardian-return-rule";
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
 *   DROPPED   a guardian link of A to an athlete whose own login is now A: nobody guards themself;
 *   HELD      (ACA-2769 b1v, SAFEGUARDING) a return hold (`guardian_return_holds`, migration 32) of B's
 *             becomes A's, first: the academy ended the person's access, and merging the account into
 *             another one of theirs never lifts that. An open hold wins over a closed one; where both
 *             are open, A's stands. The links that then move onto A are judged against it (the
 *             trigger of migration 32 fires on `user_id` too): none of them grants until staff
 *             confirm the person's return.
 *
 * The academies: people's own `people_tenants_of_user` (migration 19) and the ones the message names.
 * The invite inbox (global, ids only) moves once. Idempotent: a redelivery finds nothing of B. One
 * audit line per academy where something changed (ids and counts), published before the commit.
 */

/** One academy (inside `withTenant`). */
export async function mergeIn(em: EntityManager, pair: MergedPair): Promise<MoveCount> {
  // ACA-2769 b1v: B's return hold becomes A's before any link moves (see HELD above).
  const held = await mergeReturnHold(em, pair);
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
    moved: moved.moved + registrations + combined + held,
    dropped: moved.dropped + selfLinks,
  };
}

/*
 * ACA-2769 k1: the address key moves as one (key, version, expiry), never mixed and never with a
 * new expiry. A keeps its own unless it has no key and B has one.
 */
const KEEP_A_KEY = `guardian_return_holds.address_key IS NOT NULL OR EXCLUDED.address_key IS NULL`;

/*
 * ACA-2769 k1v: the categories a front-desk confirmation covers, as SQL (fixed values from the rule,
 * never input). With both holds open, B's stricter category (`removed`) replaces A's weaker one.
 */
const STANDARD_SQL = `(${STANDARD_CONFIRM_CAUSES.map((c) => `'${c}'`).join(", ")})`;

/**
 * B's return hold in this academy becomes A's (ACA-2769 b1v): copied onto A where A has none, made
 * A's open hold where B's is open and A's was closed (B's end's time and category), then B's row
 * goes. A's open hold is never weakened, and a closed one of B's never closes A's; with both open,
 * B's end replaces A's only when B's category needs the safeguarding tier and A's does not
 * (ACA-2769 k1v: a merge must not turn a staff removal into a front-desk return). Ids, a time and a
 * category only (and, ACA-2769 c1 + k1, the address key of a deleted account's hold with its
 * version and expiry as they are: a merge never extends a key's life). Idempotent: a
 * redelivery finds no hold of B. Returns 1 when B had one, else 0.
 */
export async function mergeReturnHold(em: EntityManager, pair: MergedPair): Promise<number> {
  await em.execute(
    `INSERT INTO guardian_return_holds
            (tenant_id, user_id, ended_at, end_cause, ended_by, cleared_at, cleared_by,
             address_key, address_key_version, address_key_expires_at)
     SELECT b.tenant_id, ?::uuid, b.ended_at, b.end_cause, b.ended_by, b.cleared_at, b.cleared_by,
            b.address_key, b.address_key_version, b.address_key_expires_at
       FROM guardian_return_holds b
      WHERE b.${TENANT_SCOPE} AND b.user_id = ?::uuid
     ON CONFLICT (tenant_id, user_id) DO UPDATE
       SET ended_at = EXCLUDED.ended_at, end_cause = EXCLUDED.end_cause,
           ended_by = EXCLUDED.ended_by, cleared_at = NULL, cleared_by = NULL,
           address_key = CASE WHEN ${KEEP_A_KEY} THEN guardian_return_holds.address_key
                              ELSE EXCLUDED.address_key END,
           address_key_version = CASE WHEN ${KEEP_A_KEY}
                                      THEN guardian_return_holds.address_key_version
                                      ELSE EXCLUDED.address_key_version END,
           address_key_expires_at = CASE WHEN ${KEEP_A_KEY}
                                         THEN guardian_return_holds.address_key_expires_at
                                         ELSE EXCLUDED.address_key_expires_at END
     WHERE EXCLUDED.cleared_at IS NULL
       AND (guardian_return_holds.cleared_at IS NOT NULL
            OR (guardian_return_holds.end_cause IN ${STANDARD_SQL}
                AND EXCLUDED.end_cause NOT IN ${STANDARD_SQL}))`,
    [pair.to.uuid, pair.from.uuid],
  );
  return countRows(
    em,
    `DELETE FROM guardian_return_holds WHERE ${TENANT_SCOPE} AND user_id = ?::uuid`,
    [pair.from.uuid],
  );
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
