import { CronJob } from "encore.dev/cron";

import { closureSweep } from "./closure";
import { trialSweep } from "./plans";

/** Starts erasure for academies whose 30-day closing grace is over (docs/policies/tenant-erasure.md). */
export const _closureSweep = new CronJob("tenancy-closure-sweep", {
  title: "Publish tenant-erasure-requested once a closing academy's grace is over",
  every: "6h",
  endpoint: closureSweep,
});

/** Trial reminders (day 10, day 14) and the switch to read-only once a trial has ended. */
export const _trialSweep = new CronJob("tenancy-trial-sweep", {
  title: "Trial reminders on day 10 and 14; read-only after day 15",
  every: "1h",
  endpoint: trialSweep,
});
