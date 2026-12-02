import { tryFromPublicId } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { recordAccountChange, type AccountChangeOutcome } from "./account-change";
import type { AccountEventKey } from "./account-events";
import type { AccountAuditActor } from "../functions/audit-publish.function";
import { db } from "../../../database/database";
import { ownershipDedupe } from "./ownership-dedupe";

/*
 * ACA-2774: an ownership change told on the accounts it touches, through the one account-change
 * table (account-events.ts): the security mail to the person's own verified address, the identity
 * security event and the push. The audit lines are the caller's (iam / tenancy write them in the
 * academy the ownership belongs to, by: caller), never the dispatcher's.
 *
 * A transfer (iam ownership-transfer.ts, tenancy org-ownership-transfer.ts; dedupe `otr_…`):
 *
 *   offered         "ownership.offered"         the owner who made the offer (a stolen session
 *                                               learns nothing new, the real owner is told at once)
 *   handed_over     "ownership.handed_over"     the owner whose ownership moved, when it is accepted
 *   received        "ownership.received"        the person who accepted it
 *
 * An owner grant given or removed on the ordinary grant paths (iam api.ts; dedupe
 * `<grant id>:given` or `<grant id>:revoked`):
 *
 *   received        "ownership.received"        the person made an owner of the academy
 *   removed         "ownership.removed"         the person whose owner role was taken away
 *   owners_changed  "ownership.owners_changed"  every other owner of the academy, so a change made
 *                                               from a stolen owner session reaches them at once
 *
 * Internal only. The account and the actor are ids the caller read from its own records; the dedupe
 * is the transfer's id or the grant's id and change, so a retried hand-off tells once.
 */

const EVENTS = new Map<string, AccountEventKey>([
  ["offered", "ownership.offered"],
  ["handed_over", "ownership.handed_over"],
  ["received", "ownership.received"],
  ["removed", "ownership.removed"],
  ["owners_changed", "ownership.owners_changed"],
]);

interface OwnershipChangeRequest {
  /** The account told (`usr_…`). */
  userId: string;
  /** offered | handed_over | received | removed | owners_changed */
  event: string;
  /** The transfer's id (`otr_…`), or an owner grant's id and change (`<grant id>:given|revoked`). */
  dedupe: string;
  /** Who made the change (`usr_…`): the offerer, the new owner, or who gave or removed the grant. */
  actorUserId: string;
}

export const ownershipChange = api(
  { expose: false, method: "POST", path: "/internal/identity/ownership-change" },
  async (req: OwnershipChangeRequest): Promise<{ outcome: AccountChangeOutcome }> =>
    guard(async () => {
      const event = EVENTS.get(req.event);
      if (!event) throw coded.invalidArgument("invalid_input", "unknown ownership event");
      const userUuid = tryFromPublicId("user", req.userId);
      const actorUuid = tryFromPublicId("user", req.actorUserId);
      const about = ownershipDedupe(req.dedupe, req.event);
      if (!userUuid || !actorUuid || !about)
        throw coded.invalidArgument("invalid_input", "unknown account, transfer or grant");
      let actor: AccountAuditActor | undefined;
      if (actorUuid !== userUuid) {
        const who = await db.queryRow<{ name: string }>`
          SELECT name FROM "user" WHERE id = ${actorUuid}`;
        actor = { userId: req.actorUserId, name: who?.name.trim() || "Member" };
      }
      const outcome = await recordAccountChange({
        event,
        userUuid,
        dedupe: req.dedupe,
        ...(actor ? { actor } : {}),
        // A service-to-service call carries no person's device or place: the mail names neither.
        device: null,
        country: null,
        details: about,
      });
      return { outcome };
    }),
);
