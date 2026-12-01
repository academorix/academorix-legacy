// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

/*
 * Better Stack heartbeat for the cron scheduler itself (launch item): hourly, it just pings. If
 * Encore's scheduler (or this service) stops, the pings stop and Better Stack alerts. The value is
 * the Encore secret `BetterStackHeartbeatScheduler`, set by a human in production only; unset = no ping.
 */
export const betterStackHeartbeatScheduler = secret("BetterStackHeartbeatScheduler");

/*
 * Proof for the client IP our own Workers forward (`platform/service-kit/rate-limit.ts`): value set by a human,
 * read only through `readAppSecret`; unset = no forwarded IP is trusted.
 */
export const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");

export const betterStackHeartbeatPubsubCanary = secret("BetterStackHeartbeatPubsubCanary");

/** The deploy guard's token (value set by a human per environment; names only in the repo). */
export const deployGuardToken = secret("DeployGuardToken");
