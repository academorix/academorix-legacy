import { withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { CronJob } from "encore.dev/cron";
import { warn } from "encore.dev/log";

import {
  DELIVERY_STUCK_MS,
  deliveryPathHealthy,
  pingHeartbeat,
  type DeliveryBacklog,
  type HeartbeatResult,
} from "../../../../../../lib/heartbeat";
import { readAppSecret } from "../../../../../../lib/secrets";
import { getOrm } from "../../../database/orm";

/*
 * Better Stack heartbeat for the delivery path (launch item). Every 5 minutes: ping only when the
 * notifications database answers AND nothing is stuck pending for more than 10 minutes:
 *
 *   deliveries        status 'queued', mode <> 'digest' (digests belong to the 15-minute digest
 *                     cron), send_at older than 10 min  → due, still unsent
 *                     status 'failed' with next_retry_at older than 10 min → retry due, not taken
 *                     status 'sending' with updated_at older than 10 min → a crashed send
 *   workflow_outbox   published_at IS NULL and created_at older than 10 min
 *
 * Unhealthy: no ping, one warning with counts only (never an id, recipient or tenant). The value
 * is the Encore secret `BetterStackHeartbeatNotifications`, set by a human in production only; unset =
 * the cron does nothing visible. Cross-academy counts use the policies' bypass clause, as
 * `ops-health.ts` does.
 */
const betterStackHeartbeatNotifications = secret("BetterStackHeartbeatNotifications");

/** Counts of what is stuck, across every academy. Throws when the database does not answer. */
export async function notificationsBacklog(): Promise<DeliveryBacklog> {
  const limitSeconds = DELIVERY_STUCK_MS / 1000;
  return withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    const rows = await em.execute<
      { queued_late: number; retry_late: number; sending_stale: number; outbox: number }[]
    >(
      `SELECT
         (SELECT count(*)::int FROM deliveries
           WHERE status = 'queued' AND mode <> 'digest'
             AND send_at < now() - (? * interval '1 second')) AS queued_late,
         (SELECT count(*)::int FROM deliveries
           WHERE status = 'failed' AND next_retry_at IS NOT NULL
             AND next_retry_at < now() - (? * interval '1 second')) AS retry_late,
         (SELECT count(*)::int FROM deliveries
           WHERE status = 'sending'
             AND updated_at < now() - (? * interval '1 second')) AS sending_stale,
         (SELECT count(*)::int FROM workflow_outbox
           WHERE published_at IS NULL
             AND created_at < now() - (? * interval '1 second')) AS outbox`,
      [limitSeconds, limitSeconds, limitSeconds, limitSeconds],
    );
    const r = rows[0];
    return {
      queuedLate: r?.queued_late ?? 0,
      retryLate: r?.retry_late ?? 0,
      sendingStale: r?.sending_stale ?? 0,
      outboxUnpublished: r?.outbox ?? 0,
    };
  });
}

/** Internal: one heartbeat run (the cron's endpoint). Never throws. */
export const notificationsHeartbeat = api(
  { expose: false, method: "POST", path: "/internal/notifications/betterstack/ping" },
  async (): Promise<{ result: HeartbeatResult | "unhealthy" }> => {
    const url = readAppSecret(betterStackHeartbeatNotifications);
    // Unset: nothing to ping, so don't even query.
    if (!url) return { result: "skipped" };
    let backlog: DeliveryBacklog;
    try {
      backlog = await notificationsBacklog();
    } catch {
      // The ORM error text may carry data: log the code only.
      warn("heartbeat_check_failed", { beat: "notifications", reason: "database" });
      return { result: "unhealthy" };
    }
    if (!deliveryPathHealthy(backlog)) {
      warn("heartbeat_skipped_unhealthy", { beat: "notifications", ...backlog });
      return { result: "unhealthy" };
    }
    return { result: await pingHeartbeat("notifications", url, warn) };
  },
);

export const _betterStackHeartbeat = new CronJob("notifications-betterstack-heartbeat", {
  title: "Better Stack heartbeat: ping when deliveries are flowing (nothing stuck over 10 minutes)",
  every: "5m",
  endpoint: notificationsHeartbeat,
});
