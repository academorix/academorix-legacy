/**
 * Better Stack heartbeat of the message retention cron (ACA-2933, incident management day 1):
 * after every run that finished (`messaging-retention`, daily 03:30 UTC), one ping; if the purge
 * stops or keeps failing, the pings stop and Better Stack alerts. The URL is the Encore secret
 * `BetterStackHeartbeatMessagingRetention`, set by a human in production only (unset = no ping),
 * read through `readAppSecret`. No thread, message or member is sent or logged.
 */
import { secret } from "encore.dev/config";
import { warn } from "encore.dev/log";

import { runThenBeat } from "../../../../../../platform/service-kit/heartbeat";
import { readAppSecret } from "../../../../../../platform/service-kit/secrets";

const betterStackHeartbeatMessagingRetention = secret("BetterStackHeartbeatMessagingRetention");

/** Runs the retention purge, then pings its heartbeat when the run finished. */
export function afterMessagingRetention<T>(work: () => Promise<T>): Promise<T> {
  return runThenBeat(
    "messaging-retention",
    readAppSecret(betterStackHeartbeatMessagingRetention),
    warn,
    work,
  );
}
