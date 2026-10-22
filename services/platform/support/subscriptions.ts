import { Subscription } from "encore.dev/pubsub";

import { auditRecorded } from "../audit/events";
import { postOpsEvent } from "./ops-slack";

/** Tenant lifecycle events (sign-up, plan change, suspension, dispute, failed payout) → Slack. */
export const _ = new Subscription(auditRecorded, "support-ops-slack", {
  handler: postOpsEvent,
});
