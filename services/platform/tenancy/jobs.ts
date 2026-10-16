import { CronJob } from "encore.dev/cron";

import { trialSweep } from "./plans";
import { moveThemes } from "./theme-move";

/** Trial reminders (day 10, day 14) and the switch to read-only once a trial has ended. */
export const _trialSweep = new CronJob("tenancy-trial-sweep", {
  title: "Trial reminders on day 10 and 14; read-only after day 15",
  every: "1h",
  endpoint: trialSweep,
});

/** Spec 049 task 9: copy the pre-049 `tenants.theme` column into `branding.theme`, then clear it. */
export const _moveThemes = new CronJob("tenancy-move-themes", {
  title: "Move academy themes into the Settings Service",
  every: "1h",
  endpoint: moveThemes,
});
