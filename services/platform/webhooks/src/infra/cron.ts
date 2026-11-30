// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { purgeDeliveriesDaily } from "../modules/webhooks/actions/purge-deliveries.action";

/** Delete webhook delivery-log rows older than 30 days. */
export const _purgeDeliveries = new CronJob("webhooks-purge-deliveries", {
  title: "Webhooks: delete delivery-log rows older than 30 days",
  schedule: "45 3 * * *",
  endpoint: purgeDeliveriesDaily,
});
