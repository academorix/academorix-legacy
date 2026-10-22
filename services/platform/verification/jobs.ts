import { CronJob } from "encore.dev/cron";

import { evidenceRetentionDaily } from "./retention";

/** Delete provider-held verification evidence whose retention deadline has passed. */
export const _evidenceRetention = new CronJob("verification-evidence-retention", {
  title: "Identity checks: delete provider-held evidence past its retention deadline",
  schedule: "30 3 * * *",
  endpoint: evidenceRetentionDaily,
});
