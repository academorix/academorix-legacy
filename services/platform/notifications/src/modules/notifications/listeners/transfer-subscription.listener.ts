import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { iam } from "~encore/clients";

import {
  transferChanged,
  type TransferChangedV1,
} from "../../../../../../academorix/academy/people/src/infra/topics";
import { authAs } from "#lib/synthetic-auth";
import { deliverIntent } from "../services/core.service";
import { guardiansOf } from "./subscriptions.listener";
import { transferAudience, transferNoticeIntents } from "../functions/transfer-notices.function";

/*
 * `people.transfer-changed` → transfer notices (NL3; rules in `transfer-notices.ts`). Recipients
 * are resolved inside the event's tenant: the approvers from iam's grants covering the transfer's
 * scope, the guardians from notifications' own guardian links. Redelivery-safe (dedupe key per
 * transfer, change and recipient); a failed delivery to one person never stops the rest.
 */

export async function onTransferChanged(m: TransferChangedV1): Promise<void> {
  if (m.version !== 1) return;
  const audience = transferAudience(m.status);
  // A rejection needs no lookup: it reaches the requester only (transfer-notices.ts).
  if (!audience && m.status !== "rejected") return;
  let approverUserIds: string[] = [];
  let guardianUserIds: string[] = [];
  if (audience === "approvers") {
    const { holders } = await iam.permissionHolders(
      { permission: "transfers.approve", coversPath: m.scopePath },
      { authData: authAs({ tenantID: m.tenantId, name: "Transfer notices" }) },
    );
    approverUserIds = holders.map((h) => h.userId);
  } else if (audience === "guardians")
    guardianUserIds = (await guardiansOf(m.tenantId, [m.athleteId])).get(m.athleteId) ?? [];
  for (const intent of transferNoticeIntents(m, { approverUserIds, guardianUserIds }))
    await deliverIntent(m.tenantId, intent).catch((e: unknown) =>
      warn("transfer notice not delivered", {
        error: e instanceof Error ? e.constructor.name : "error",
      }),
    );
}

export const _transferNotices = new Subscription(transferChanged, "notifications-transfers", {
  handler: onTransferChanged,
});
