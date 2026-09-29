import { CronJob } from "encore.dev/cron";

import { goalsDaily } from "./api-goals";

/** Goals: achieve met goals, miss unmet ones past their due date, and warn 7 days ahead. */
export const _goalsDaily = new CronJob("development-goals-daily", {
  title: "Goals: auto-achieve, mark missed, due-soon notices",
  schedule: "30 3 * * *",
  endpoint: goalsDaily,
});
