import { CronJob } from "encore.dev/cron";

import { runPortraitJob } from "./api";

/** Media day: run the queued portrait jobs (the local fake provider only). */
export const _runPortraitJobs = new CronJob("mediaday-run-jobs", {
  title: "Media day: run queued portrait jobs",
  every: "1m",
  endpoint: runPortraitJob,
});
