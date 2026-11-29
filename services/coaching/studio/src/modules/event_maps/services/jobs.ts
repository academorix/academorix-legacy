import { CronJob } from "encore.dev/cron";

import { eventMapRetentionDaily } from "../actions/retention";

/** Delete shot & event map events older than each academy's retention window (row 12.24). */
export const _eventMapRetention = new CronJob("studio-event-map-retention", {
  title: "Shot & event maps: delete events past each academy's retention window",
  schedule: "20 3 * * *",
  endpoint: eventMapRetentionDaily,
});
