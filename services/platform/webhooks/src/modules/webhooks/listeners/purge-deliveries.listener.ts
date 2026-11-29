// Academorix file contract:
// Purpose: Declares the daily 03:45 cron job webhooks-purge-deliveries that calls the retention endpoint.
// Boundary: what purge-deliveries.listener declares and nothing the rest of the webhooks module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import { CronJob } from "encore.dev/cron";

import { purgeDeliveriesDaily } from "../actions/purge-deliveries.action";

/** Delete webhook delivery-log rows older than 30 days. */
export const _purgeDeliveries = new CronJob("webhooks-purge-deliveries", {
  title: "Webhooks: delete delivery-log rows older than 30 days",
  schedule: "45 3 * * *",
  endpoint: purgeDeliveriesDaily,
});
