import { notificationIntent } from "@academorix/domain";
import { Subscription } from "encore.dev/pubsub";

import {
  goalAchieved,
  goalCheered,
  goalDueSoon,
  goalNudged,
  goalProposed,
  goalStatusChanged,
  type GoalAchievedV1,
  type GoalCheeredV1,
  type GoalDueSoonV1,
  type GoalNudgedV1,
  type GoalProposedV1,
  type GoalStatusChangedV1,
} from "../../../../../../academorix/coaching/player-development/src/infra/topics";
import { deliverIntent } from "../services/core.service";
import { guardiansOf } from "./subscriptions.listener";

/*
 * Goal events → `progress.goal_updated` intents (every handler redelivery-safe: the dedupe key
 * is the event's own plus the recipient). No numbers and no notes ever travel — a title and a
 * link to the goal.
 *
 *   development.goal-proposed        → the coaches of the goal's team
 *   development.goal-status-changed  approved → the athlete and guardians; declined → whoever
 *                                    can see it (athlete + guardians); extended / missed /
 *                                    dropped → the athlete and guardians
 *   development.goal-achieved        → the athlete and guardians (the award itself is silent)
 *   development.goal-due-soon        → the athlete and guardians
 *   development.goal-cheered         → the athlete (a guardian's cheer; no replies)
 *   development.goal-nudged          → the athlete and guardians (spec 057 V.44: a fortnightly
 *                                    check-in prompt, one "nearly there"; positive, no numbers)
 */

async function family(m: { tenantId: string; athleteId: string; athleteUserId: string | null }) {
  const guardians = (await guardiansOf(m.tenantId, [m.athleteId])).get(m.athleteId) ?? [];
  return [...new Set([...(m.athleteUserId ? [m.athleteUserId] : []), ...guardians])];
}

async function send(
  tenantId: string,
  recipients: readonly string[],
  m: { goalId: string; athleteId: string; occurredAt: string; dedupeKey: string },
  title: string,
  body: string,
) {
  for (const userId of recipients)
    await deliverIntent(
      tenantId,
      notificationIntent("progress", "goal_updated", {
        recipientUserId: userId,
        athleteId: m.athleteId,
        createdAt: m.occurredAt,
        dedupeKey: `goal_updated:${m.dedupeKey}:${userId}`,
        title,
        body,
        data: { goalId: m.goalId, athleteId: m.athleteId },
      }),
    );
}

export async function onGoalProposed(m: GoalProposedV1): Promise<void> {
  if (m.version !== 1) return;
  await send(
    m.tenantId,
    m.coachUserIds,
    m,
    "A goal to review",
    `"${m.title}" was proposed by ${m.proposedByRole === "guardian" ? "a guardian" : "the athlete"}. Approve or decline it.`,
  );
}

const STATUS_COPY: Record<GoalStatusChangedV1["kind"], (t: string) => [string, string]> = {
  approved: (t) => ["Goal approved", `"${t}" is on — good luck!`],
  declined: (t) => ["Goal not approved", `The coach didn't approve "${t}". See why in the app.`],
  extended: (t) => ["More time for a goal", `"${t}" has a new due date.`],
  dropped: (t) => ["Goal dropped", `The coach dropped "${t}".`],
  missed: (t) => [
    "Goal past its date",
    `"${t}" wasn't reached this time — talk to the coach about next steps.`,
  ],
};

export async function onGoalStatusChanged(m: GoalStatusChangedV1): Promise<void> {
  if (m.version !== 1) return;
  const [title, body] = STATUS_COPY[m.kind](m.title);
  await send(m.tenantId, await family(m), m, title, body);
}

export async function onGoalAchieved(m: GoalAchievedV1): Promise<void> {
  if (m.version !== 1) return;
  await send(
    m.tenantId,
    await family(m),
    m,
    "Goal achieved!",
    `"${m.title}" is done — a Goal achieved badge is on the player card.`,
  );
}

export async function onGoalDueSoon(m: GoalDueSoonV1): Promise<void> {
  if (m.version !== 1) return;
  await send(
    m.tenantId,
    await family(m),
    m,
    "A goal is due soon",
    `"${m.title}" is due in a week.`,
  );
}

const NUDGE_COPY: Record<GoalNudgedV1["kind"], (t: string) => [string, string]> = {
  check_in: (t) => [
    "How's your goal going?",
    `Add a quick check-in on "${t}" — your coach will see it.`,
  ],
  nearly_there: (t) => ["Nearly there!", `You're close to "${t}". Keep it up!`],
};

export async function onGoalNudged(m: GoalNudgedV1): Promise<void> {
  if (m.version !== 1) return;
  const [title, body] = NUDGE_COPY[m.kind](m.title);
  await send(m.tenantId, await family(m), m, title, body);
}

export async function onGoalCheered(m: GoalCheeredV1): Promise<void> {
  if (m.version !== 1 || !m.athleteUserId) return;
  await send(
    m.tenantId,
    [m.athleteUserId],
    m,
    "Someone's cheering you on",
    `Your family cheered "${m.title}".`,
  );
}

export const _goalProposed = new Subscription(goalProposed, "notifications-goal-proposed", {
  handler: onGoalProposed,
});
export const _goalStatus = new Subscription(goalStatusChanged, "notifications-goal-status", {
  handler: onGoalStatusChanged,
});
export const _goalAchieved = new Subscription(goalAchieved, "notifications-goal-achieved", {
  handler: onGoalAchieved,
});
export const _goalDueSoon = new Subscription(goalDueSoon, "notifications-goal-due-soon", {
  handler: onGoalDueSoon,
});
export const _goalNudged = new Subscription(goalNudged, "notifications-goal-nudged", {
  handler: onGoalNudged,
});
export const _goalCheered = new Subscription(goalCheered, "notifications-goal-cheered", {
  handler: onGoalCheered,
});
