import { CronJob } from "encore.dev/cron";

import { purgeOldDraftsDaily } from "./drafts";
import { purgeOldPromptsDaily } from "./retention";
import { purgeOldThreadsDaily } from "./thread-retention";

/** AI drafts are kept 90 days (docs/AI.md §2.10); their feedback goes with them. */
export const _draftRetention = new CronJob("assistant-draft-retention", {
  title: "Purge AI drafts older than 90 days",
  schedule: "45 3 * * *",
  endpoint: purgeOldDraftsDaily,
});

/** Saved chat prompts are kept 90 days (DPIA C7). */
export const _promptRetention = new CronJob("assistant-prompt-retention", {
  title: "Purge saved AI chat prompts older than 90 days",
  schedule: "50 3 * * *",
  endpoint: purgeOldPromptsDaily,
});

/** Saved conversations are kept 90 days after their last message (threads.ts). */
export const _threadRetention = new CronJob("assistant-thread-retention", {
  title: "Purge saved AI conversations idle for more than 90 days",
  schedule: "55 3 * * *",
  endpoint: purgeOldThreadsDaily,
});
