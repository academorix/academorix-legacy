import { CronJob } from "encore.dev/cron";

import { purgeOldDraftsDaily } from "./drafts";

/** AI drafts are kept 90 days (docs/AI.md §2.10); their feedback goes with them. */
export const _draftRetention = new CronJob("assistant-draft-retention", {
  title: "Purge AI drafts older than 90 days",
  schedule: "45 3 * * *",
  endpoint: purgeOldDraftsDaily,
});
