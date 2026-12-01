// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { runDispatch } from "../modules/campaigns/actions/api-campaigns.action";
import { sweepMarketingJobInputs } from "../modules/campaigns/actions/job-inputs.action";
import { runBoostSync } from "../modules/site/actions/api-boost";
import { runSiteDownloadSweep } from "../modules/site/actions/site-downloads.action";
import { sweepSiteForms } from "../modules/site/actions/site-forms.action";
import { runSiteImageSweep } from "../modules/site/actions/site-images.action";
import { runSitePostCheck } from "../modules/site/actions/site-post-checks.action";
import { runSiteSchedules } from "../modules/site/actions/site-schedule.action";
import { runConnectRequestSweep } from "../modules/site/actions/site-widget-connect.action";
import { runWidgetKeySweep } from "../modules/site/actions/site-widget-keys.action";
import { syncCrmLeads } from "../modules/website_leads/actions/crm-twenty.action";
import { retryWebsiteLeads } from "../modules/website_leads/actions/website-leads.action";

export const _dispatch = new CronJob("marketing-dispatch", {
  title: "Send due marketing campaigns (quiet hours, caps, per-tenant batches)",
  every: "1m",
  endpoint: runDispatch,
});

export const _jobInputsSweep = new CronJob("marketing-job-inputs-sweep", {
  title: "Delete queued-job input (may hold personal data) a day after its last use",
  every: "1h",
  endpoint: sweepMarketingJobInputs,
});

export const _siteDownloadSweep = new CronJob("marketing-site-downloads-sweep", {
  title: "Website downloads: delete PDFs no website document has used for 30 days",
  every: "1h",
  endpoint: runSiteDownloadSweep,
});

export const _sweepSiteForms = new CronJob("marketing-site-forms-sweep", {
  title: "Website forms: delete unconfirmed requests after 24 hours, batch the staff notice",
  every: "5m",
  endpoint: sweepSiteForms,
});

export const _siteImageSweep = new CronJob("marketing-site-images-sweep", {
  title: "Website pictures: re-read photo consent, delete withdrawn and long-unused pictures",
  every: "1h",
  endpoint: runSiteImageSweep,
});

export const _sitePostCheck = new CronJob("marketing-site-post-check", {
  title: "Website: mark social post cards whose post is gone",
  schedule: "30 3 * * *",
  endpoint: runSitePostCheck,
});

export const _siteSchedules = new CronJob("marketing-site-schedules", {
  title: "Website: publish what was scheduled for now",
  every: "1m",
  endpoint: runSiteSchedules,
});

export const _connectRequestSweep = new CronJob("marketing-widget-connect-sweep", {
  title: "Website widget connect: delete requests that ended a day ago",
  every: "24h",
  endpoint: runConnectRequestSweep,
});

export const _widgetKeySweep = new CronJob("marketing-widget-keys-sweep", {
  title: "Website widget keys: delete keys stopped 90 days ago and old usage counts",
  every: "24h",
  endpoint: runWidgetKeySweep,
});

export const _syncCrmLeads = new CronJob("marketing-crm-leads-sync", {
  title: "Send website leads to the Twenty CRM (retry with backoff + 30-day purge)",
  every: "5m",
  endpoint: syncCrmLeads,
});

export const _retryWebsiteLeads = new CronJob("marketing-website-leads-retry", {
  title: "Email website form submissions the landing could not deliver (retry + 30-day purge)",
  every: "5m",
  endpoint: retryWebsiteLeads,
});

export const _boostSync = new CronJob("marketing-boost-sync", {
  title: "Boost: pause adverts whose switch or add-on ended, end finished boosts, refresh counts",
  every: "1h",
  endpoint: runBoostSync,
});
