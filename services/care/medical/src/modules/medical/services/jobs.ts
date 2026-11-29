import { CronJob } from "encore.dev/cron";

import { republishAlertFlags } from "../actions/alert-flag";
import { clearanceLifecycleDaily } from "../actions/lifecycle";

/** Pre-participation clearances: reminders at 30 / 14 / 7 / 0 days, then the lapse republish. */
export const _clearanceLifecycle = new CronJob("medical-clearance-lifecycle", {
  title: "Medical clearances: expiry reminders (30 / 14 / 7 / 0 days) and the lapse to ineligible",
  schedule: "30 4 * * *",
  endpoint: clearanceLifecycleDaily,
});

/** ACA-2151: republish, once, the alert flag of records published under an older rule. */
export const _alertFlagRepublish = new CronJob("medical-alert-flag-republish", {
  title:
    "Medical alert flag: republish records still on an older rule (emergency information only)",
  schedule: "15 * * * *",
  endpoint: republishAlertFlags,
});
