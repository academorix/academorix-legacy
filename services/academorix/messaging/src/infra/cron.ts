// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { purgeDaily } from "../modules/messaging/actions/api.action";

export const _retention = new CronJob("messaging-retention", {
  title: "Purge messages past retention (7 years with a minor, 2 years otherwise)",
  schedule: "30 3 * * *",
  endpoint: purgeDaily,
});
