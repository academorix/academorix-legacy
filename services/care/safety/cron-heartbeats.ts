/**
 * Better Stack heartbeat of the late-pickup cron (ACA-2933, incident management day 1): after
 * every run that finished (`safety-late-pickups`, every 5 minutes), one ping. If the cron stops
 * or keeps failing, the pings stop and Better Stack alerts. The URL is the Encore secret
 * `BetterStackHeartbeatLatePickups`, set by a human in production only (unset = no ping), read
 * through `readAppSecret`; nothing about a child, a session or an academy is sent or logged.
 */
import { secret } from "encore.dev/config";
import { warn } from "encore.dev/log";

import { runThenBeat } from "../../platform/service-kit/heartbeat";
import { readAppSecret } from "../../platform/service-kit/secrets";

const betterStackHeartbeatLatePickups = secret("BetterStackHeartbeatLatePickups");

/** Runs the late-pickup check, then pings its heartbeat when the run finished. */
export function afterLatePickups<T>(work: () => Promise<T>): Promise<T> {
  return runThenBeat("late-pickups", readAppSecret(betterStackHeartbeatLatePickups), warn, work);
}
