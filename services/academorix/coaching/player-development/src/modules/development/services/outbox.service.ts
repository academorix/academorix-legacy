import { createOutbox } from "@academorix/workflows";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";

import {
  auditRecorded,
  type AuditRecordedV1,
} from "../../../../../../../platform/audit/src/infra/topics";
import {
  goalAchieved,
  goalStatusChanged,
  type GoalAchievedV1,
  type GoalStatusChangedV1,
} from "../../../infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * development's transactional outbox (BL 14.18): the workflows library's standalone emit + drain
 * over `event_outbox`. Goal events are staged inside the write's `withTenant` transaction and
 * published after commit, in order per tenant; the `development-outbox-relay` cron drains what a
 * crash left behind. Subscribers dedupe on the payload's `dedupeKey`.
 */
export type DevelopmentEvent =
  | { topic: "goal-achieved"; message: GoalAchievedV1 }
  | { topic: "goal-status-changed"; message: GoalStatusChangedV1 }
  | { topic: "audit-recorded"; message: AuditRecordedV1 };

export const outbox = createOutbox({
  getOrm,
  publish: async (topic, payload) => {
    switch (topic) {
      case "goal-achieved":
        await goalAchieved.publish(payload as GoalAchievedV1);
        return;
      case "goal-status-changed":
        await goalStatusChanged.publish(payload as GoalStatusChangedV1);
        return;
      case "audit-recorded":
        await auditRecorded.publish(payload as AuditRecordedV1);
        return;
      default:
        throw new Error(`Unknown development outbox topic "${topic}"`);
    }
  },
  onDeferred: (e) =>
    warn("development outbox drain deferred to the relay cron", { error: String(e) }),
});

/** Stage an event in the caller's transaction. */
export async function stageEvent(
  em: EntityManager,
  tenantId: string,
  e: DevelopmentEvent,
): Promise<void> {
  await outbox.emit(em, tenantId, e.topic, e.message);
}
