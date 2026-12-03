// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { meterPortraitJobs, runPortraitJob } from "../modules/mediaday/actions/api.action";
import { sweepReferenceRetention } from "../modules/mediaday/actions/api-reference.action";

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

/**
 * Media day sets (ACA-867, CTO 2 Dec): delete reference photos past their retention (30 days after
 * upload unless a scheduled or live set holds them, a scheduled one only up to 60 days ahead or
 * 60 days after creation without a date; 30 days after the last set ended; at once when the athlete
 * left). Storage object and row together (five tries, then an ops alert); counts-only audit.
 */
export const _sweepReferencePhotos = new CronJob("mediaday-reference-retention", {
  title: "Media day: delete reference photos past their retention",
  every: "24h",
  endpoint: sweepReferenceRetention,
});
