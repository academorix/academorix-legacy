// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { reconcileFootbarWebhooks } from "../modules/wearables/actions/webhook-reconcile.action";

/**
 * ACA-2983: webhook deliveries older than the replay window are dropped; once a day, read the
 * newest sessions of the users who had a counted drop and import what is missing. Budget-aware
 * (Discovery allows 100 requests a week for every academy) and idempotent.
 */
export const _footbarWebhookReconcile = new CronJob("wearables-webhook-reconcile", {
  title: "Footbar: import sessions whose stale webhook deliveries were dropped",
  schedule: "40 3 * * *",
  endpoint: reconcileFootbarWebhooks,
});
