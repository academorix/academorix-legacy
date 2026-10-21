import { CronJob } from "encore.dev/cron";

import { clearanceLifecycleDaily } from "./lifecycle";

/** Pre-participation clearances: reminders at 30 / 14 / 7 / 0 days, then the lapse republish. */
export const _clearanceLifecycle = new CronJob("medical-clearance-lifecycle", {
  title: "Medical clearances: expiry reminders (30 / 14 / 7 / 0 days) and the lapse to ineligible",
  schedule: "30 4 * * *",
  endpoint: clearanceLifecycleDaily,
});
