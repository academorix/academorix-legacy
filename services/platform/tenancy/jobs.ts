import { CronJob } from "encore.dev/cron";

import { trialSweep } from "./plans";

/** Trial reminders (day 10, day 14) and the switch to read-only once a trial has ended. */
export const _trialSweep = new CronJob("tenancy-trial-sweep", {
  title: "Trial reminders on day 10 and 14; read-only after day 15",
  every: "1h",
  endpoint: trialSweep,
});
