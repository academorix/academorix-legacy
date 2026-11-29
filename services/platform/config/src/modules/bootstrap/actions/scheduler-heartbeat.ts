import { api } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { CronJob } from "encore.dev/cron";
import { warn } from "encore.dev/log";

import { pingHeartbeat, type HeartbeatResult } from "../../../../../../lib/heartbeat";
import { readAppSecret } from "../../../../../../lib/secrets";

/*
 * Better Stack heartbeat for the cron scheduler itself (launch item): hourly, it just pings. If
 * Encore's scheduler (or this service) stops, the pings stop and Better Stack alerts. The value is
 * the Encore secret `BetterStackHeartbeatScheduler`, set by a human in production only; unset = no ping.
 */
const betterStackHeartbeatScheduler = secret("BetterStackHeartbeatScheduler");

/** Internal: one heartbeat run (the cron's endpoint). Never throws. */
export const schedulerHeartbeat = api(
  { expose: false, method: "POST", path: "/internal/config/betterstack/ping" },
  async (): Promise<{ result: HeartbeatResult }> => ({
    result: await pingHeartbeat("scheduler", readAppSecret(betterStackHeartbeatScheduler), warn),
  }),
);

export const _schedulerHeartbeat = new CronJob("config-betterstack-heartbeat", {
  title: "Better Stack heartbeat: the cron scheduler is running",
  every: "1h",
  endpoint: schedulerHeartbeat,
});
