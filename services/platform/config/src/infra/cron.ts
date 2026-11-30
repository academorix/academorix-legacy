// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { schedulerHeartbeat } from "../modules/bootstrap/actions/scheduler-heartbeat.action";

export const _schedulerHeartbeat = new CronJob("config-betterstack-heartbeat", {
  title: "Better Stack heartbeat: the cron scheduler is running",
  every: "1h",
  endpoint: schedulerHeartbeat,
});
