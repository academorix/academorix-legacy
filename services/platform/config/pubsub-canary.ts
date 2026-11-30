/**
 * The Pub/Sub delivery canary (ACA-2933, incident management day 1): proves events published on
 * a topic reach their subscriber, which no HTTP monitor can see.
 *
 *   cron `config-pubsub-canary`      every 5 minutes, publishes one canary on `monitoring-canary`
 *   subscription `config-pubsub-canary-record`
 *                                    keeps the publish time of the newest canary it was handed
 *                                    (cache `config/canary/delivered`), then pings the Better Stack
 *                                    heartbeat `BetterStackHeartbeatPubsubCanary` when that canary
 *                                    arrived inside the 15-minute window
 *   `GET /health/pubsub`             public: ok while the newest delivered canary is at most
 *                                    15 minutes old (or none was ever kept), 503 when stale or
 *                                    the store cannot be read
 *
 * The event is a version and a time only (no tenant, person, id or secret); the answer is words
 * and a time. The heartbeat URL is an Encore secret set by a human in production only (unset = no
 * ping), read through `readAppSecret`. The pure part is pubsub-canary-model.ts.
 */
import { api } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { CronJob } from "encore.dev/cron";
import { warn } from "encore.dev/log";
import { Subscription, Topic } from "encore.dev/pubsub";

import { pingHeartbeat } from "../../lib/heartbeat";
import { readAppSecret } from "../../lib/secrets";
import { canaryDeliveries } from "./cache";
import {
  cachedPubsubHealth,
  canaryPing,
  canarySentAt,
  deliveryOnTime,
  newestDelivery,
  type CanaryPingV1,
} from "./pubsub-canary-model";

const betterStackHeartbeatPubsubCanary = secret("BetterStackHeartbeatPubsubCanary");

/** The one cache key the subscriber writes and the health check reads. */
const MARK = { name: "delivered" } as const;

/**
 * `config.monitoring-canary` v1: one per canary run (every 5 minutes), published and consumed by
 * this service only. A version and a time; nothing about an academy or a person.
 */
export const monitoringCanary = new Topic<CanaryPingV1>("monitoring-canary", {
  deliveryGuarantee: "at-least-once",
});

/** Internal: publish one canary (the cron's endpoint). */
export const publishCanary = api(
  { expose: false, method: "POST", path: "/internal/config/pubsub-canary/publish" },
  async (): Promise<{ sentAt: string }> => {
    const ping = canaryPing(Date.now());
    await monitoringCanary.publish(ping);
    return { sentAt: ping.sentAt };
  },
);

export const _pubsubCanary = new CronJob("config-pubsub-canary", {
  title: "Pub/Sub canary: publish one test event (a time only) for the delivery health check",
  every: "5m",
  endpoint: publishCanary,
});

/**
 * Keeps the newest delivered canary's publish time. A message that is not a canary is dropped
 * (logged value-free). A store failure throws, so Pub/Sub redelivers.
 */
export const _pubsubCanaryRecord = new Subscription(
  monitoringCanary,
  "config-pubsub-canary-record",
  {
    handler: async (msg: CanaryPingV1): Promise<void> => {
      const sentAt = canarySentAt(msg);
      if (sentAt === null) {
        warn("pubsub_canary_malformed", { topic: "monitoring-canary" });
        return;
      }
      const kept = await canaryDeliveries.get(MARK);
      const next = newestDelivery(kept, sentAt);
      if (next !== kept) await canaryDeliveries.set(MARK, next);
      if (deliveryOnTime(sentAt, Date.now()))
        await pingHeartbeat("pubsub-canary", readAppSecret(betterStackHeartbeatPubsubCanary), warn);
    },
  },
);

const pubsubCheck = cachedPubsubHealth(async () => (await canaryDeliveries.get(MARK)) ?? null);

/**
 * Public by design: the Better Stack monitor "Academorix Pub/Sub delivery" (keyword `"ok":true`).
 * `{"ok":…,"status":"ok|degraded","checks":{"pubsub":"ok|stale|unknown","store":"ok|fail"},
 * "checkedAt":"…"}`, 200 when ok and 503 otherwise, held 15 s in memory per instance.
 */
export const healthPubsub = api.raw(
  { expose: true, auth: false, method: "GET", path: "/health/pubsub" },
  async (_req, res) => {
    const result = await pubsubCheck();
    res.writeHead(result.ok ? 200 : 503, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(result));
  },
);
