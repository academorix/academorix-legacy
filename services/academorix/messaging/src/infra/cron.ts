// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { purgeDaily } from "../modules/messaging/actions/api.action";
import { replayHeldReplies } from "../modules/messaging/listeners/whatsapp-inbound.listener";

export const _retention = new CronJob("messaging-retention", {
  title: "Purge messages past retention (7 years with a minor, 2 years otherwise)",
  schedule: "30 3 * * *",
  endpoint: purgeDaily,
});

/** Every 5 minutes: the replay sweep (a held reply waits at most that long after reopening). */
export const _inboundReplay = new CronJob("messaging-inbound-replay", {
  title: "Replay inbound replies held while messaging was closed, once it is open again",
  every: "5m",
  endpoint: replayHeldReplies,
});
