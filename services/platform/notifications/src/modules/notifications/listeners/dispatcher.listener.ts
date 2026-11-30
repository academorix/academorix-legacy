import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { withBatchScope } from "../functions/batch-reads.function";
import { dispatchDue, dispatchPaceEntries, errLabel } from "../services/core.service";
import { requestDispatch, type DispatchLane } from "../services/dispatch-request.service";
import {
  notificationDispatch,
  notificationDispatchUrgent,
  type NotificationDispatchV1,
} from "../../../infra/topics";
import { concurrencyFrom } from "../services/rate-limits.service";

/*
 * The dispatch lanes (ACA-2242). A bulk batch of intents (announcements, marketing: fanout.ts
 * `deliverIntents` with `lanes`) writes its inbox and delivery rows and answers; these
 * subscriptions send the rows. `emitIntents` (the emergency fan-out) still sends its own rows in
 * the request, in groups (fanout.ts); the deliveries cron is its backstop.
 *
 *   notification-dispatch-urgent   only urgent rows (safeguarding: priority 0 push, then 1 email /
 *                                  SMS / WhatsApp). Its own subscription, so an emergency is sent
 *                                  while the other lane is still working through an announcement.
 *   notification-dispatch          every due row of the academy, priority first (urgent rows a
 *                                  lost urgent message left behind go first here too)
 *   notifications-deliveries cron  every minute, the backstop for both (api.ts `runDeliveries`)
 *
 * A run claims up to `LANE_BATCH` rows at a time (FOR UPDATE SKIP LOCKED: two runs never take the
 * same row), reads the academy's facts once for the run (batch-reads.ts), sends up to the
 * operator's concurrency at once within each provider's rate (rate-limits.ts), and commits each
 * outcome on its own. It stops after
 * `LANE_BUDGET_MS`; if rows are left it wakes its lane again. Each send carries the delivery id as
 * its idempotency key (one per recipient and channel), and the start of each send is committed
 * before the provider is called, so a run killed half-way is finished by the next run with every
 * message sent once (core.ts `releaseInterruptedClaims`).
 */

/** Rows per claim in a lane run. */
export const LANE_BATCH = 50;

/** A lane run stops after this long and hands what is left to a fresh message (ack deadline 10 m). */
export const LANE_BUDGET_MS = 4 * 60_000;

/** Sends one lane run makes before it re-checks its budget. */
const ROWS_PER_ROUND = 500;

/**
 * Drain one lane of one academy: claim, load, send, until nothing is due or the budget is spent.
 * Returns how many were attempted and whether rows are left.
 */
export async function drainLane(
  tenantId: string,
  lane: DispatchLane,
  budgetMs = LANE_BUDGET_MS,
): Promise<{ attempted: number; more: boolean }> {
  return withBatchScope(tenantId, async () => {
    const concurrency = concurrencyFrom(await dispatchPaceEntries());
    const until = Date.now() + budgetMs;
    let attempted = 0;
    for (;;) {
      const n = await dispatchDue(tenantId, {
        lane: lane === "urgent" ? "urgent" : undefined,
        batch: LANE_BATCH,
        concurrency,
        maxRows: ROWS_PER_ROUND,
      });
      attempted += n;
      if (n < ROWS_PER_ROUND) return { attempted, more: false };
      if (Date.now() >= until) return { attempted, more: true };
    }
  });
}

async function onDispatch(lane: DispatchLane, m: NotificationDispatchV1): Promise<void> {
  const r = await drainLane(m.tenantId, lane);
  if (r.more) await requestDispatch(m.tenantId, [lane]);
}

export const _notificationDispatchUrgent = new Subscription(
  notificationDispatchUrgent,
  "notification-dispatch-urgent",
  {
    handler: (m) =>
      onDispatch("urgent", m).catch((e: unknown) => {
        warn("urgent dispatch run failed; retried", { error: errLabel(e) });
        throw e;
      }),
    ackDeadline: "10m",
    maxConcurrency: 20,
    retryPolicy: { minBackoff: "1s", maxBackoff: "1m", maxRetries: 20 },
  },
);

export const _notificationDispatch = new Subscription(
  notificationDispatch,
  "notification-dispatch",
  {
    handler: (m) =>
      onDispatch("bulk", m).catch((e: unknown) => {
        warn("dispatch run failed; retried", { error: errLabel(e) });
        throw e;
      }),
    ackDeadline: "10m",
    maxConcurrency: 8,
    retryPolicy: { minBackoff: "5s", maxBackoff: "5m", maxRetries: 20 },
  },
);
