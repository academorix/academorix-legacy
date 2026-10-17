import { CronJob } from "encore.dev/cron";

import { sweepCustomDomains } from "./domains";
import { trialSweep } from "./plans";

/** Trial reminders (day 10, day 14) and the switch to read-only once a trial has ended. */
export const _trialSweep = new CronJob("tenancy-trial-sweep", {
  title: "Trial reminders on day 10 and 14; read-only after day 15",
  every: "1h",
  endpoint: trialSweep,
});

/** Custom domains not live yet: DNS + certificate re-check for their first 72 h (ADR 0014 §7). */
export const _customDomainSweep = new CronJob("tenancy-custom-domain-sweep", {
  title: "Re-check custom domains that aren't live yet",
  every: "10m",
  endpoint: sweepCustomDomains,
});
