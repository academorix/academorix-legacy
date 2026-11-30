// Academorix file contract:
// Purpose: Subscribes to audit.recorded and hands each event to the ops Slack poster.
// Boundary: what subscriptions.listener declares and nothing the rest of the ops_monitoring module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { Subscription } from "encore.dev/pubsub";

import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { postOpsEvent } from "../services/ops-slack.service";

/** Tenant lifecycle events (sign-up, plan change, suspension, dispute, failed payout) → Slack. */
export const _ = new Subscription(auditRecorded, "support-ops-slack", {
  handler: postOpsEvent,
});
