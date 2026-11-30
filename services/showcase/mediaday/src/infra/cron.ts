// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { meterPortraitJobs, runPortraitJob } from "../modules/mediaday/actions/api.action";

/** Media day: run the queued portrait jobs (the local fake provider only). */
export const _runPortraitJobs = new CronJob("mediaday-run-jobs", {
  title: "Media day: run queued portrait jobs",
  every: "1m",
  endpoint: runPortraitJob,
});

/** Media day: charge the succeeded portraits the AI ledger could not be told about at the time. */
export const _meterPortraitJobs = new CronJob("mediaday-meter-jobs", {
  title: "Media day: charge unmetered portraits",
  every: "10m",
  endpoint: meterPortraitJobs,
});
