// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { retentionSweep } from "../modules/audit/actions/retention.action";

export const _retentionSweep = new CronJob("audit-retention-sweep", {
  title: "Purge an erased academy's audit log once retention.audit.years ends",
  every: "24h",
  endpoint: retentionSweep,
});
