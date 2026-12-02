// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { deliverPending } from "../modules/payroll/actions/op.action";
import { retentionSweep } from "../modules/payroll/actions/retention.action";

export const _deliver = new CronJob("payroll-deliver", {
  title: "Deliver payroll's pending audit events and ledger postings",
  every: "5m",
  endpoint: deliverPending,
});

export const _retentionSweep = new CronJob("payroll-retention-sweep", {
  title:
    "Purge an erased academy's pay runs and pay profiles once retention.financial.years have passed since the end of each record's VAT period",
  every: "24h",
  endpoint: retentionSweep,
});
