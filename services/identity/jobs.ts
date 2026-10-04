import { CronJob } from "encore.dev/cron";

import { breachRecheck } from "./breach-check";

/** Breached-password re-checks queued while the lookup was unavailable (spec 044, 5.4). */
export const _breachRecheckHourly = new CronJob("identity-breach-recheck", {
  title: "Re-check passwords accepted while the breach lookup was unavailable",
  schedule: "17 * * * *",
  endpoint: breachRecheck,
});
