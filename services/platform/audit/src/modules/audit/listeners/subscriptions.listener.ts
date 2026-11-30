import { Subscription } from "encore.dev/pubsub";

import { appendAuditEvent } from "../services/chain.service";
import { auditRecorded } from "../../../infra/topics";

/** Every service's writes land here and are sealed onto their tenant's chain. */
export const _ = new Subscription(auditRecorded, "audit-append", {
  handler: async (msg) => {
    await appendAuditEvent(msg);
  },
});
