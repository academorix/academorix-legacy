import { TRIAL_DAYS, TRIAL_REMINDER_DAYS, notificationIntent } from "@academorix/domain";
import { Subscription } from "encore.dev/pubsub";

import {
  trialNurture,
  trialReminder,
  type TrialNurtureV1,
  type TrialReminderV1,
} from "../tenancy/events";
import { deliverIntent } from "./core";

/*
 * `tenancy.trial-reminder` → `account.trial_reminder` for each recipient (the academy's
 * `settings.billing.manage` holders), in-app and by email. Account notices are mandatory, so
 * preferences can't mute them. Redelivery-safe: the dedupe key is (tenant, trial day). The last
 * reminder (day 14) renders the nurture sequence's "choose your plan" email (core.ts emailFor).
 *
 * `tenancy.trial-nurture` → `tips.trial_tip`, email only, to the same people: category `tips` is
 * not mandatory, so the recipient's preferences (and the email's "Manage notifications" link) turn
 * it off. Deduped per (recipient, step). Replies go to the team inbox.
 */

/** Where replies to Academorix's trial emails go (the copy says "reply to this email"). */
export const TRIAL_REPLY_TO = "hello@academorix.com";

const TIP_TITLES: Record<string, string> = {
  structure: "Set up your academy",
  athletes: "Add your athletes",
  session: "Run your first session",
  coach: "Invite a coach",
  invoice: "Send your first invoice",
};

export function trialReminderCopy(m: Pick<TrialReminderV1, "daysLeft">) {
  const days = m.daysLeft === 1 ? "1 day" : `${m.daysLeft} days`;
  return {
    title: `Your free trial ends in ${days}`,
    body: `Your ${TRIAL_DAYS}-day trial ends in ${days}. Choose a plan to keep working — after the trial your academy becomes read-only until you do. Nothing is deleted.`,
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
        data: {
          day: m.day,
          daysLeft: m.daysLeft,
          trialEndsAt: m.trialEndsAt,
          ...(m.day === TRIAL_REMINDER_DAYS[TRIAL_REMINDER_DAYS.length - 1]
            ? { replyTo: TRIAL_REPLY_TO }
            : {}),
        },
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

export async function onTrialNurture(m: TrialNurtureV1): Promise<number> {
  if (m.version !== 1) return 0;
  let sent = 0;
  for (const userId of new Set(m.recipientUserIds)) {
    const r = await deliverIntent(
      m.tenantId,
      notificationIntent("tips", "trial_tip", {
        recipientUserId: userId,
        createdAt: m.occurredAt,
        dedupeKey: `trial_tip:${m.step}`,
        channels: ["email"],
        title: TIP_TITLES[m.step] ?? "Getting started",
        body: "A getting-started tip for your Academorix trial.",
        data: { step: m.step, day: m.day, trialEndsAt: m.trialEndsAt, replyTo: TRIAL_REPLY_TO },
      }),
    );
    if (!r.duplicate) sent += 1;
  }
  return sent;
}

export const _trialNurture = new Subscription(trialNurture, "notifications-trial-nurture", {
  handler: async (m) => {
    await onTrialNurture(m);
  },
});
