// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { renewCalendarChannels } from "../modules/calendar_sync/actions/workers.action";

export const _renew = new CronJob("calendar-sync-renew-channels", {
  title: "Renew calendar push channels / Graph subscriptions close to expiry",
  every: "1h",
  endpoint: renewCalendarChannels,
});
