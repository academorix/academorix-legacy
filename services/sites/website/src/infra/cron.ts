// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { purgeWebsiteContentCounts } from "../modules/content/actions/content-activity.action";
import { publishDueWebsitePages } from "../modules/content/actions/content-pages.action";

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
