import { TRIAL_DAYS, notificationIntent } from "@academorix/domain";
import { Subscription } from "encore.dev/pubsub";

import { trialReminder, type TrialReminderV1 } from "../tenancy/events";
import { deliverIntent } from "./core";

/*
 * `tenancy.trial-reminder` → `account.trial_reminder` for each recipient (the academy's
 * `settings.billing.manage` holders), in-app and by email. Account notices are mandatory, so
 * preferences can't mute them. Redelivery-safe: the dedupe key is (tenant, trial day).
 */

export function trialReminderCopy(m: Pick<TrialReminderV1, "daysLeft">) {
  // One whole sentence per variant, so server-text catalogs translate each (ru / ar).
  return m.daysLeft === 1
    ? {
        title: "Your free trial ends in 1 day",
        body: `Your ${TRIAL_DAYS}-day trial ends in 1 day. Choose a plan to keep working — after the trial your academy becomes read-only until you do. Nothing is deleted.`,
      }
    : {
        title: `Your free trial ends in ${m.daysLeft} days`,
        body: `Your ${TRIAL_DAYS}-day trial ends in ${m.daysLeft} days. Choose a plan to keep working — after the trial your academy becomes read-only until you do. Nothing is deleted.`,
      };
}

export async function onTrialReminder(m: TrialReminderV1): Promise<number> {
  if (m.version !== 1) return 0;
  const copy = trialReminderCopy(m);
  let sent = 0;
  for (const userId of new Set(m.recipientUserIds)) {
    const r = await deliverIntent(
      m.tenantId,
      notificationIntent("account", "trial_reminder", {
        recipientUserId: userId,
        createdAt: m.occurredAt,
        dedupeKey: `trial_reminder:${m.day}`,
        channels: ["in_app", "email"],
        ...copy,
        data: { day: m.day, daysLeft: m.daysLeft, trialEndsAt: m.trialEndsAt },
      }),
    );
    if (!r.duplicate) sent += 1;
  }
  return sent;
}

export const _trialReminders = new Subscription(trialReminder, "notifications-trial-reminder", {
  handler: async (m) => {
    await onTrialReminder(m);
  },
});
