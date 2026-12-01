/**
 * Delivery monitor of the `safety-dsl-rota` subscription (ACA-2933, freeze promotion #7): the age
 * of the oldest undelivered grant-changed message, the messages retrying and the dead-letter
 * count. It pages through the Pub/Sub delivery canary's Better Stack heartbeat (r2, CTO ruling):
 * the canary pings only while {@link dslRotaDeliveryHealth} answers healthy, so a withheld ping
 * opens the incident (apps/academorix/docs/src/internal/runbooks/incident.md §5b). No log alert pages on it.
 *
 *   subscription `safety-dsl-rota`   its handler runs through {@link dslRotaDeliveryTracked}: a
 *                                    failed attempt keeps the message's id and event time, a later
 *                                    success drops it, a failed last attempt counts a dead letter,
 *                                    and a message that arrives already late notes its age
 *   `GET /internal/safety/dsl-rota-delivery/health`
 *                                    internal, tenant-free: healthy or not, the reasons and three
 *                                    counts (the Pub/Sub canary reads it before it pings)
 *   `POST /internal/safety/dsl-rota-delivery/dead-letters/clear`
 *                                    internal: after the dead-lettered grant changes were replayed,
 *                                    an operator clears the count so the canary pings again
 *   cron `safety-dsl-rota-delivery-check`
 *                                    every minute: reads those facts, and when the oldest is older
 *                                    than 10 minutes or a message dead-lettered, logs
 *                                    `safety.dsl_rota_routing_delayed` once per episode, for
 *                                    diagnosis only (nothing pages on the line)
 *
 * The facts are Pub/Sub message ids, times and a count; the incident is fixed words and counts. No
 * tenant, person, grant or case is kept, logged or sent. The pure part, thresholds included, is
 * dsl-rota-delivery-model.ts.
 */
import { currentRequest } from "encore.dev";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, warn } from "encore.dev/log";

import {
  dslRotaDeadLetters,
  dslRotaLateArrival,
  dslRotaPending,
  dslRotaRaised,
} from "./src/infra/cache";
import {
  DSL_ROTA_DELAYED_LOG,
  DSL_ROTA_DELIVERY_THRESHOLDS,
  DSL_ROTA_SUBSCRIPTION,
  addPending,
  delayIncident,
  deliveryReading,
  dslRotaHealth,
  evaluateDelivery,
  markChanged,
  messageTime,
  removePending,
  retryingCount,
  trackDelivery,
  type DeliveryMeta,
  type DeliveryStore,
  type DslRotaDelayReason,
  type DslRotaHealth,
} from "./dsl-rota-delivery-model";

/** The one key of each keyspace. */
const KEY = { name: "dsl-rota" } as const;

/** The production store: the safety cache (read-modify-write; a lost write only blurs a number). */
const store: DeliveryStore = {
  async addPending(entry) {
    const kept = await dslRotaPending.get(KEY);
    await dslRotaPending.set(KEY, { entries: addPending(kept?.entries, entry, Date.now()) });
  },
  async removePending(id) {
    const kept = await dslRotaPending.get(KEY);
    if (!kept?.entries.some((e) => e.id === id)) return;
    await dslRotaPending.set(KEY, { entries: removePending(kept.entries, id) });
  },
  async countDeadLetter() {
    await dslRotaDeadLetters.increment(KEY, 1);
  },
  async noteLateArrival(ageMs) {
    const kept = await dslRotaLateArrival.get(KEY);
    if (kept === undefined || ageMs > kept) await dslRotaLateArrival.set(KEY, Math.round(ageMs));
  },
};

/** The Pub/Sub delivery being handled, or null outside one (a direct call in a test). */
function deliveryMeta(): DeliveryMeta | null {
  const req = currentRequest();
  return req && req.type === "pubsub-message"
    ? { messageId: req.messageId, attempt: req.deliveryAttempt }
    : null;
}

/**
 * Wraps the `safety-dsl-rota` handler with the delivery monitor. The handler's own answer stands:
 * a failure is thrown on so Pub/Sub retries it.
 */
export function dslRotaDeliveryTracked<M extends { occurredAt?: unknown }>(
  handler: (msg: M) => Promise<void>,
): (msg: M) => Promise<void> {
  return (msg) =>
    trackDelivery(deliveryMeta(), messageTime(msg.occurredAt, Date.now()), () => handler(msg), {
      store,
      log: (code, fields) => warn(code, { ...fields, subscription: DSL_ROTA_SUBSCRIPTION }),
    });
}

/** Internal: one check (the cron's endpoint). Answers what it raised, counts only. */
export const checkDslRotaDelivery = api(
  { expose: false, method: "POST", path: "/internal/safety/dsl-rota-delivery/check" },
  async (): Promise<{
    raised: DslRotaDelayReason[];
    oldestUndeliveredMinutes: number | null;
    deadLetters: number;
  }> => {
    const [pending, late, dead, mark] = await Promise.all([
      dslRotaPending.get(KEY),
      dslRotaLateArrival.get(KEY),
      dslRotaDeadLetters.get(KEY),
      dslRotaRaised.get(KEY),
    ]);
    const reading = deliveryReading(pending?.entries, late, dead, Date.now());
    const { raise, next } = evaluateDelivery(reading, mark, DSL_ROTA_DELIVERY_THRESHOLDS);
    const incident = delayIncident(reading, raise);
    // The alert first: a mark written before a lost log line would swallow the page.
    if (raise.length > 0) error(DSL_ROTA_DELAYED_LOG, { ...incident });
    if (markChanged(mark, next)) await dslRotaRaised.set(KEY, next);
    return {
      raised: raise,
      oldestUndeliveredMinutes: incident.oldestUndeliveredMinutes,
      deadLetters: incident.deadLetters,
    };
  },
);

/**
 * Internal, tenant-free: the rota's routing health now (not deduped). The Pub/Sub canary
 * (platform/config/pubsub-canary.ts) pings its heartbeat only when this answers healthy. Counts
 * only: no message id, tenant, person, grant or case.
 */
export const dslRotaDeliveryHealth = api(
  { expose: false, method: "GET", path: "/internal/safety/dsl-rota-delivery/health" },
  async (): Promise<DslRotaHealth> => {
    const now = Date.now();
    const [pending, late, dead] = await Promise.all([
      dslRotaPending.get(KEY),
      dslRotaLateArrival.get(KEY),
      dslRotaDeadLetters.get(KEY),
    ]);
    return dslRotaHealth(
      deliveryReading(pending?.entries, late, dead, now),
      retryingCount(pending?.entries, now),
      DSL_ROTA_DELIVERY_THRESHOLDS,
    );
  },
);

/**
 * Internal: the replay step's last move (apps/academorix/docs/src/internal/runbooks/incident.md §5b). Once every dead-lettered
 * grant change was replayed and handled, an operator clears the count, so the health answers
 * healthy again and the canary pings. Answers how many it cleared; logs that count only.
 */
export const clearDslRotaDeadLetters = api(
  { expose: false, method: "POST", path: "/internal/safety/dsl-rota-delivery/dead-letters/clear" },
  async (): Promise<{ cleared: number }> => {
    const cleared = (await dslRotaDeadLetters.get(KEY)) ?? 0;
    await dslRotaDeadLetters.delete(KEY);
    warn("dsl_rota_dead_letters_cleared", { subscription: DSL_ROTA_SUBSCRIPTION, cleared });
    return { cleared };
  },
);

export const _dslRotaDeliveryCheck = new CronJob("safety-dsl-rota-delivery-check", {
  title: "DSL rota delivery: log when grant changes wait over 10 min or dead-letter (counts only)",
  every: "1m",
  endpoint: checkDslRotaDelivery,
});
