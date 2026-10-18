import { CronJob } from "encore.dev/cron";

import { purgeDeliveriesDaily } from "./retention";

/** Delete webhook delivery-log rows older than 30 days. */
export const _purgeDeliveries = new CronJob("webhooks-purge-deliveries", {
  title: "Webhooks: delete delivery-log rows older than 30 days",
  schedule: "45 3 * * *",
  endpoint: purgeDeliveriesDaily,
});
