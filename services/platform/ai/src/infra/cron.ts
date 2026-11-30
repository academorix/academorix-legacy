// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { foldOldUsageDaily } from "../modules/ai/actions/retention.action";
import { expireVideoReservationsAll } from "../modules/ai/actions/video-allowance.action";

export const _usageRetention = new CronJob("ai-usage-retention", {
  title: "Fold AI usage detail past the retention period into monthly totals",
  schedule: "55 3 * * *",
  endpoint: foldOldUsageDaily,
});

export const _videoReservationExpiry = new CronJob("ai-video-reservation-expiry", {
  title: "Give back Video Analytics reservations a lost job never settled or released",
  every: "1h",
  endpoint: expireVideoReservationsAll,
});
