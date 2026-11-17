// Academorix file contract:
// Purpose: Declares the nightly cron job that calls the event map retention sweep.
// Boundary: what event-map-retention.listener declares and nothing the rest of the event_maps module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { CronJob } from "encore.dev/cron";

import { eventMapRetentionDaily } from "../actions/retention.action";

/** Delete shot & event map events older than each academy's retention window (row 12.24). */
export const _eventMapRetention = new CronJob("studio-event-map-retention", {
  title: "Shot & event maps: delete events past each academy's retention window",
  schedule: "20 3 * * *",
  endpoint: eventMapRetentionDaily,
});
