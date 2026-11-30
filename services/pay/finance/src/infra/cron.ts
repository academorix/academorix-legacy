// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { deliverPending } from "../modules/finance/actions/op.action";
import { retentionSweep } from "../modules/finance/actions/retention.action";
import { sweepFinanceJobInputs } from "../modules/reporting/actions/job-inputs.action";

export const _deliver = new CronJob("finance-deliver", {
  title: "Deliver finance's pending audit events and ledger postings",
  every: "5m",
  endpoint: deliverPending,
});

export const _retentionSweep = new CronJob("finance-retention-sweep", {
  title:
    "Purge an erased academy's payroll and expense records once retention.financial.years have passed since the end of each record's VAT period",
  every: "24h",
  endpoint: retentionSweep,
});

export const _jobInputsSweep = new CronJob("finance-job-inputs-sweep", {
  title: "Delete queued-job input (may hold personal data) a day after its last use",
  every: "1h",
  endpoint: sweepFinanceJobInputs,
});
