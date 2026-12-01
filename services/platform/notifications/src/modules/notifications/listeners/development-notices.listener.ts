import { assessmentPublishedIntents } from "@academorix/domain";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import {
  cardUpdated,
  type CardUpdatedV1,
} from "../../../../../../academorix/coaching/player-development/src/infra/topics";
import { deliverIntent } from "../services/core.service";
import { guardiansOf } from "./subscriptions.listener";

/*
 * `development.card-updated` → `progress.assessment_published` (notification gaps audit,
 * 2026-11-11: "Assessment published" used to fire for nobody). The athlete's guardians and the
 * athlete (when they have their own login) hear that a new assessment is ready: in-app + push,
 * with no scores, no notes, no attribute names. Recipients come from notifications' own guardian
 * links, inside the tenant. One notice per assessment per person (the dedupe key), so a
 * redelivered event or a second save of the same assessment tells nobody twice. Family delivery
 * goes through `deliverIntent`, so a setup-mode or sandbox academy reaches families in-app only.
 */
export async function onAssessmentSaved(m: CardUpdatedV1): Promise<void> {
  if (m.version !== 1) return;
  // A save that changed nothing is not news.
  if (m.changed.length === 0) return;
  const guardians = (await guardiansOf(m.tenantId, [m.athleteId])).get(m.athleteId) ?? [];
  const intents = assessmentPublishedIntents({
    assessmentId: m.assessmentId,
    athleteId: m.athleteId,
    recipientUserIds: [...guardians, ...(m.athleteUserId ? [m.athleteUserId] : [])],
    at: m.occurredAt,
  });
  for (const intent of intents)
    await deliverIntent(m.tenantId, intent).catch((e: unknown) =>
      warn("assessment notice not delivered", {
        error: e instanceof Error ? e.constructor.name : "error",
      }),
    );
}

export const _assessments = new Subscription(cardUpdated, "notifications-assessments", {
  handler: onAssessmentSaved,
});
