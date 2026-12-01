import { CronJob } from "encore.dev/cron";

import { republishAlertFlagsCron } from "./cron-heartbeats";
import { clearanceLifecycleDaily } from "./lifecycle";

/** Pre-participation clearances: reminders at 30 / 14 / 7 / 0 days, then the lapse republish. */
export const _clearanceLifecycle = new CronJob("medical-clearance-lifecycle", {
  title: "Medical clearances: expiry reminders (30 / 14 / 7 / 0 days) and the lapse to ineligible",
  schedule: "30 4 * * *",
  endpoint: clearanceLifecycleDaily,
});

/**
 * ACA-2151: republish, once, the alert flag of records published under an older rule. The endpoint
 * runs it, then pings the Better Stack heartbeat (cron-heartbeats.ts, ACA-2933).
 */
export const _alertFlagRepublish = new CronJob("medical-alert-flag-republish", {
  title:
    "Medical alert flag: republish records still on an older rule (emergency information only)",
  schedule: "15 * * * *",
  endpoint: republishAlertFlagsCron,
});
