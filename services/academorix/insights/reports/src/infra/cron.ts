// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { runDueDigests } from "../modules/digests/actions/cron.action";
import { sweepReportsJobInputs } from "../modules/digests/actions/job-inputs.action";
import { runWeeklyDigestsNow } from "../modules/digests/actions/weekly-digest.action";

export const _digests = new CronJob("reports-digests", {
  title: "Send scheduled report digests",
  every: "15m",
  endpoint: runDueDigests,
});

export const _jobInputsSweep = new CronJob("reports-job-inputs-sweep", {
  title: "Delete queued-job input (may hold personal data) a day after its last use",
  every: "1h",
  endpoint: sweepReportsJobInputs,
});

export const _weeklyDigests = new CronJob("reports-weekly-digests", {
  title: "Weekly digests (academy day + hour, default Sunday 18:00): staff and families",
  every: "1h",
  endpoint: runWeeklyDigestsNow,
});
