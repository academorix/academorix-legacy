// Secrets of this service, declared in one place. Read one only through readAppSecret (services/lib/secrets.ts).
import { secret } from "encore.dev/config";

/*
 * Better Stack heartbeat for the cron scheduler itself (launch item): hourly, it just pings. If
 * Encore's scheduler (or this service) stops, the pings stop and Better Stack alerts. The value is
 * the Encore secret `BetterStackHeartbeatScheduler`, set by a human in production only; unset = no ping.
 */
export const betterStackHeartbeatScheduler = secret("BetterStackHeartbeatScheduler");
