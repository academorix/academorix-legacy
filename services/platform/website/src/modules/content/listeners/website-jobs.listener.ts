// Academorix file contract:
// Purpose: Declares the cron jobs that publish due scheduled pages and purge the redirect and fallback counters after 90 days.
// Boundary: what website-jobs.listener declares and nothing the rest of the content module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { CronJob } from "encore.dev/cron";

import { purgeWebsiteContentCounts } from "../actions/content-activity.action";
import { publishDueWebsitePages } from "../../../../content-pages";

/**
 * Publish the pages an operator scheduled, when their time has come (only while the operator who
 * scheduled still holds `website`; see `runDuePages`).
 */
export const _websitePublishDuePages = new CronJob("website-publish-due-pages", {
  title: "Publish the website pages that were scheduled",
  every: "1m",
  endpoint: publishDueWebsitePages,
});

/** The use and fallback counters the public site writes are kept 90 days (`COUNTS_RETENTION_DAYS`). */
export const _websiteContentCountsRetention = new CronJob("website-content-counts-retention", {
  title: "Purge website redirect and fallback counters older than 90 days",
  schedule: "20 3 * * *",
  endpoint: purgeWebsiteContentCounts,
});
