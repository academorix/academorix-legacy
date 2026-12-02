// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import {
  expireVideoUsageAll,
  purgeVideoUsageDaily,
} from "../modules/video_allowance/actions/video-usage.action";

// ACA-2797: both do nothing until rows are here (`carve.ai_video_usage.enabled`, off everywhere).
export const _usageReservationExpiry = new CronJob("video-allowance-reservation-expiry", {
  title: "Give back Video Analytics reservations a lost job never settled or released",
  every: "1h",
  endpoint: expireVideoUsageAll,
});

export const _usageRetention = new CronJob("video-allowance-usage-retention", {
  title: "Delete Video Analytics job rows past the academy's AI usage retention period",
  schedule: "10 4 * * *",
  endpoint: purgeVideoUsageDaily,
});
