/**
 * Delivery monitor of the `safety-dsl-rota` subscription (ACA-2933, freeze promotion #7): the age
 * of the oldest undelivered grant-changed message and the dead-letter count, raised as an incident
 * through the existing path (a Better Stack log alert on an error line, as for the account-erased
 * dead letters, docs/runbooks/incident.md §1).
 *
 *   subscription `safety-dsl-rota`   its handler runs through {@link dslRotaDeliveryTracked}: a
 *                                    failed attempt keeps the message's id and event time, a later
 *                                    success drops it, a failed last attempt counts a dead letter,
 *                                    and a message that arrives already late notes its age
 *   cron `safety-dsl-rota-delivery-check`
 *                                    every minute: reads those facts, and when the oldest is older
 *                                    than 10 minutes or a message dead-lettered, logs
 *                                    `safety.dsl_rota_routing_delayed` once per episode (the
 *                                    Better Stack alert "Academorix safeguarding routing delayed")
 *
 * The facts are Pub/Sub message ids, times and a count; the incident is fixed words and counts. No
 * tenant, person, grant or case is kept, logged or sent. The pure part, thresholds included, is
 * dsl-rota-delivery-model.ts.
 */
import { currentRequest } from "encore.dev";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, warn } from "encore.dev/log";

import { dslRotaDeadLetters, dslRotaLateArrival, dslRotaPending, dslRotaRaised } from "./cache";
import {
  DSL_ROTA_DELAYED_LOG,
  DSL_ROTA_DELIVERY_THRESHOLDS,
  DSL_ROTA_SUBSCRIPTION,
  addPending,
  delayIncident,
  deliveryReading,
  evaluateDelivery,
  markChanged,
  messageTime,
  removePending,
  trackDelivery,
  type DeliveryMeta,
  type DeliveryStore,
  type DslRotaDelayReason,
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

export const _dslRotaDeliveryCheck = new CronJob("safety-dsl-rota-delivery-check", {
  title:
    "DSL rota delivery: alert when grant changes wait over 10 min or dead-letter (counts only)",
  every: "1m",
  endpoint: checkDslRotaDelivery,
});
