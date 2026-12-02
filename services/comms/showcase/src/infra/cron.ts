// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import {
  retentionSweep,
  runRenderJobs,
  takedownHandoffs,
  takedownSweep,
} from "../modules/showcase/actions/internal";

/** Showcase: render queued jobs on our own workers in the academy's data region. */
export const _runRenderJobs = new CronJob("showcase-run-jobs", {
  title: "Showcase: render queued jobs",
  every: "1m",
  endpoint: runRenderJobs,
});

/** Showcase: take down every output a take-down or a consent withdrawal reaches (within 5 minutes). */
export const _takedownSweep = new CronJob("showcase-takedown", {
  title: "Showcase: take-down sweep",
  every: "5m",
  endpoint: takedownSweep,
});

/** Showcase: retry the hand-offs a take-down still owes (community removal, files hide). */
export const _takedownHandoffs = new CronJob("showcase-handoffs", {
  title: "Showcase: take-down hand-offs",
  every: "15m",
  endpoint: takedownHandoffs,
});

/** Showcase: delete expired drafts and outputs. */
export const _retention = new CronJob("showcase-retention", {
  title: "Showcase: retention",
  schedule: "40 3 * * *",
  endpoint: retentionSweep,
});
