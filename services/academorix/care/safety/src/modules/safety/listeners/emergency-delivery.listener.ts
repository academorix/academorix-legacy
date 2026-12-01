import { fromPublicId, InvalidIdError, withGlobal, withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import {
  emergencyDeliveryFailed,
  type EmergencyDeliveryFailedV1,
} from "../../../../../../../platform/notifications/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * Emergency alerts that could not be delivered (ACA-2242, CTO ruling 25 Nov).
 *
 * Notifications re-sends an emergency push once when its first attempt was cut off after the
 * provider call; if that re-send fails too, or the delivery is found unfinished a second time, it
 * reports the recipient on `emergency-delivery-failed` with reason "failed". A recipient with no
 * working device (no push token, or the provider answered "bounced") is reported there too, with
 * reason "no_device" (ACA-2251). Here:
 *
 *   - the recipient's row in the alert's roll-call gets `undelivered_at` (first report wins; a
 *     redelivered message changes nothing), and the roll-call shows them "not delivered" until
 *     they acknowledge (views.ts `recipientWire`);
 *   - `undeliveredUnacknowledged` counts, across every academy, recipients whose push FAILED in
 *     the last 24 hours who have not acknowledged; `emergencyDeliveriesHealthy` is the emergency
 *     heartbeat's predicate (unhealthy while that count is above 0). "no_device" never counts:
 *     stale tokens are common, and staff phone those people from the roll-call. "Acknowledged" is
 *     the roll-call's own: `ack_at` set (safe, need help, or staff confirmed they reached them
 *     another way when closing the alert, `confirmReached` in console.ts).
 *
 * Ids and times only: no name, child or text is read or logged.
 */

/** A recipient not delivered longer ago than this no longer holds the heartbeat unhealthy. */
export const UNDELIVERED_LOOKBACK_MS = 24 * 60 * 60_000;

/** The report's reason; a v1 message without one (published before ACA-2251) is "failed". */
export const undeliveredReason = (m: Pick<EmergencyDeliveryFailedV1, "reason">) =>
  m.reason === "no_device" ? ("no_device" as const) : ("failed" as const);

/** Record one report on the recipient's roll-call row (idempotent). Returns the rows changed. */
export async function markUndelivered(m: EmergencyDeliveryFailedV1): Promise<number> {
  let ids: { broadcast: string; user: string };
  try {
    ids = {
      broadcast: fromPublicId("emergencyBroadcast", m.broadcastId),
      user: fromPublicId("user", m.recipientUserId),
    };
  } catch (e) {
    if (!(e instanceof InvalidIdError)) throw e;
    // Never retried: a malformed id can't name a roll-call row.
    warn("emergency delivery report with a malformed id; ignored", { deliveryId: m.deliveryId });
    return 0;
  }
  const rows = await withTenant(await getOrm(), { tenantID: m.tenantId }, (em) =>
    em.execute<{ n: number }[]>(
      `WITH changed AS (
         UPDATE emergency_recipients SET undelivered_at = ?::timestamptz, undelivered_reason = ?
          WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
            AND broadcast_id = ?::uuid AND user_id = ?::uuid AND undelivered_at IS NULL
          RETURNING 1)
       SELECT count(*)::int AS n FROM changed`,
      [m.failedAt, undeliveredReason(m), ids.broadcast, ids.user],
    ),
  );
  return rows[0]?.n ?? 0;
}

export const _emergencyDeliveryFailed = new Subscription(
  emergencyDeliveryFailed,
  "safety-emergency-delivery-failed",
  { handler: async (m) => void (await markUndelivered(m)) },
);

/**
 * Recipients, across every academy, whose emergency push failed in the last 24 hours and who have
 * not acknowledged it (reason "no_device" never counts, ACA-2251). Throws when the database does not answer. Cross-academy count
 * through the policies' bypass clause (a number only).
 */
export async function undeliveredUnacknowledged(now = new Date()): Promise<number> {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    const rows = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM emergency_recipients
        WHERE undelivered_at IS NOT NULL AND ack_at IS NULL AND undelivered_at > ?::timestamptz
          AND COALESCE(undelivered_reason, 'failed') = 'failed'`,
      [new Date(now.getTime() - UNDELIVERED_LOOKBACK_MS).toISOString()],
    );
    return rows[0]?.n ?? 0;
  });
}

/**
 * The emergency heartbeat's delivery predicate: true (healthy) when no recipient of the last 24 h
 * is both not delivered and unacknowledged. The Better Stack emergency heartbeat
 * (`emergency-heartbeat.ts`) withholds its ping while that count is above 0.
 */
export async function emergencyDeliveriesHealthy(now = new Date()): Promise<boolean> {
  return (await undeliveredUnacknowledged(now)) === 0;
}
