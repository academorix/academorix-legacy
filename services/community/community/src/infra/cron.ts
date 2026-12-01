// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import {
  purgeHourly,
  reconcileConsentsAll,
} from "../modules/data_lifecycle/actions/lifecycle.action";
import { imageScanSweep } from "../modules/feed/services/image-scan";

export const _consentReconcile = new CronJob("community-consent-reconcile", {
  title:
    "Community: re-read people's photo consent and the Consent Centre's answers (a lost event)",
  every: "15m",
  endpoint: reconcileConsentsAll,
});

export const _purge = new CronJob("community-purge", {
  title: "Community: expire stories, drop removed media, purge past retention, delete old replays",
  schedule: "10 * * * *",
  endpoint: purgeHourly,
});

export const _imageScanSweep = new CronJob("community-image-scan", {
  title:
    "Community: check new photos with the image moderation provider (holds only, never removes)",
  every: "2m",
  endpoint: imageScanSweep,
});
