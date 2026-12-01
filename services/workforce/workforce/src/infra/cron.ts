// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { handoverRetentionDaily } from "../modules/workforce/functions/handover-retention";
import { sweepStatuses } from "../modules/workforce/functions/status-sweep";

export const _handoverRetention = new CronJob("workforce-handover-retention", {
  title: "Shift handovers: delete 90 days after they were written",
  schedule: "35 3 * * *",
  endpoint: handoverRetentionDaily,
});

export const _statusSweep = new CronJob("workforce-status-sweep", {
  title: "Workforce: clear staff status words past their end",
  every: "10m",
  endpoint: sweepStatuses,
});
