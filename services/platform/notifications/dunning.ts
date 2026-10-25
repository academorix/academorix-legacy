import { notificationIntent } from "@academorix/domain";
import { Subscription } from "encore.dev/pubsub";

import { dunningStageReached, type DunningStageV1 } from "../tenancy/events";
import { deliverIntent } from "./core";

/*
 * `tenancy.dunning-stage` → `account.subscription_unpaid` for each recipient (the academy's
 * `settings.billing.manage` holders), in-app and by email (row 2.71, D-10: the owner is notified
 * at each stage). Account notices are mandatory, so preferences can't mute them. Redelivery-safe:
 * the dedupe key is (stage, unpaid-since), so a second unpaid spell notifies again.
 */

export function dunningCopy(m: Pick<DunningStageV1, "stage" | "suspendsAfterDays">) {
  return m.stage === "read_only"
    ? {
        title: "Your academy is read-only",
        body: m.suspendsAfterDays
          ? `Your Academorix subscription is unpaid, so staff can only view and export for now. Families are not affected. Update your payment method to restore access at once — the academy is suspended after ${m.suspendsAfterDays} unpaid days. Nothing is deleted.`
          : "Your Academorix subscription is unpaid, so staff can only view and export for now. Families are not affected. Update your payment method to restore access at once. Nothing is deleted.",
      }
    : {
        title: "Your academy is suspended",
        body: "Your Academorix subscription is still unpaid, so the academy is suspended. Your data is kept. Update your payment method to restore access at once.",
      };
}

export async function onDunningStage(m: DunningStageV1): Promise<number> {
  if (m.version !== 1) return 0;
  const copy = dunningCopy(m);
  let sent = 0;
  for (const userId of new Set(m.recipientUserIds)) {
    const r = await deliverIntent(
      m.tenantId,
      notificationIntent("account", "subscription_unpaid", {
        recipientUserId: userId,
        createdAt: m.occurredAt,
        dedupeKey: `subscription_unpaid:${m.stage}:${m.unpaidSince}`,
        channels: ["in_app", "email"],
        ...copy,
        data: { stage: m.stage, unpaidSince: m.unpaidSince },
      }),
    );
    if (!r.duplicate) sent += 1;
  }
  return sent;
}

export const _dunningStage = new Subscription(dunningStageReached, "notifications-dunning-stage", {
  handler: async (m) => {
    await onDunningStage(m);
  },
});
