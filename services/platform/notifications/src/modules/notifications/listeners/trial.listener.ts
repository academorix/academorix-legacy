import { TRIAL_DAYS, notificationIntent, trialNoticeStage } from "@academorix/domain";
import { Subscription } from "encore.dev/pubsub";

import { trialReminder, type TrialReminderV1 } from "../../../../../identity/tenancy/src/infra/topics";
import { deliverIntent } from "../services/core.service";

/*
 * `tenancy.trial-reminder` → `account.trial_reminder` for each recipient (the academy's
 * `settings.billing.manage` holders), in-app and by email. Account notices are mandatory, so
 * preferences can't mute them. Redelivery-safe: the dedupe key is (tenant, notice offset).
 *
 * Legal v2.2 T11: 7 days and 1 day before the trial ends, the day it ends, and 30, 60, 83 and 89
 * days after (while the end-of-service lifecycle is in force). Every notice says no charge is made
 * without the academy choosing a plan; the ones after the end say when the data is deleted.
 */

type Copy = Pick<
  TrialReminderV1,
  "daysLeft" | "trialDays" | "offset" | "stage" | "exportUntil" | "deletesOn"
>;

const inDays = (n: number) => (n === 1 ? "1 day" : `${n} days`);
const onDay = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : "");

/** The stage a message speaks to (an older message without one is a pre-expiry reminder). */
export const stageOf = (m: Pick<TrialReminderV1, "stage" | "offset">) =>
  m.stage === "ending" || m.stage === "ended" || m.stage === "archived" || m.stage === "deleting"
    ? m.stage
    : typeof m.offset === "number"
      ? trialNoticeStage(m.offset)
      : "ending";

export function trialReminderCopy(m: Copy) {
  const noCharge = "We never charge you unless you choose a plan.";
  const deletes = m.deletesOn ? ` Its data is deleted on ${onDay(m.deletesOn)} unless you do.` : "";
  switch (stageOf(m)) {
    case "ended":
      return {
        title: "Your free trial has ended",
        body: m.exportUntil
          ? `Your academy is read-only. You can export your data until ${onDay(m.exportUntil)}; then it is archived and deleted on ${onDay(m.deletesOn)}. Choose a plan to keep working. ${noCharge}`
          : `Your academy is read-only until you choose a plan. ${noCharge}`,
      };
    case "archived":
      return {
        title: "Your academy is archived",
        body: `The 30-day export window after your trial has closed and your academy is archived. Choose a plan to bring it back.${deletes} ${noCharge}`,
      };
    case "deleting":
      return {
        title: `Your academy's data is deleted in ${inDays(m.daysLeft)}`,
        body: `Your academy has been archived since its trial ended.${deletes || " Choose a plan to bring it back."} ${noCharge}`,
      };
    default:
      return {
        title: `Your free trial ends in ${inDays(m.daysLeft)}`,
        body: `Your ${m.trialDays ?? TRIAL_DAYS}-day trial ends in ${inDays(m.daysLeft)}. Choose a plan to keep working — after the trial your academy becomes read-only until you do. ${noCharge}`,
      };
  }
}

export async function onTrialReminder(m: TrialReminderV1): Promise<number> {
  if (m.version !== 1) return 0;
  const copy = trialReminderCopy(m);
  // One notice per offset; a message from before T11 keeps its trial-day key.
  const dedupeKey =
    typeof m.offset === "number" ? `trial_notice:${m.offset}` : `trial_reminder:${m.day}`;
  let sent = 0;
  for (const userId of new Set(m.recipientUserIds)) {
    const r = await deliverIntent(
      m.tenantId,
      notificationIntent("account", "trial_reminder", {
        recipientUserId: userId,
        createdAt: m.occurredAt,
        dedupeKey,
        channels: ["in_app", "email"],
        ...copy,
        data: {
          day: m.day,
          daysLeft: m.daysLeft,
          trialEndsAt: m.trialEndsAt,
          trialDays: m.trialDays ?? TRIAL_DAYS,
          stage: stageOf(m),
          exportUntil: m.exportUntil ?? null,
          deletesOn: m.deletesOn ?? null,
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
