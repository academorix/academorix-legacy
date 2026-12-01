/**
 * The pure part of the `safety-dsl-rota` delivery monitor (ACA-2933, freeze promotion #7; no
 * Encore imports, so plain vitest runs its tests). dsl-rota-delivery.ts binds it to the cache, the
 * subscription and the check cron.
 *
 * `safety-dsl-rota` (iam.grant-changed) keeps the Designated Safeguarding Lead rota: while it is
 * late, a concern can reach a removed lead or no lead at all. Two numbers watch it:
 *
 *   oldest undelivered  the age of the oldest grant-changed message the subscriber has tried and
 *                       not yet handled (it failed and Pub/Sub is retrying it), or the age a message
 *                       already had when it first arrived (a backlog), measured from the event's
 *                       `occurredAt`
 *   dead letters        messages whose last allowed attempt failed, so Pub/Sub moved them to the
 *                       dead-letter queue and the rota never got them
 *
 * How it pages (CTO ruling, promotion #7 r2): not through a log alert. The Pub/Sub delivery canary
 * (services/platform/config/src/modules/config/actions/pubsub-canary.ts) pings its Better Stack heartbeat only while
 * {@link dslRotaHealth} says the rota's routing is healthy: no delay past its limit, no message
 * retrying past its limit and no dead letter. When it is not, the ping is withheld and Better
 * Stack opens an incident once the heartbeat's grace runs out (about 15 minutes).
 *
 * For diagnosis, the check cron still logs {@link DSL_ROTA_DELAYED_LOG} once per episode (the
 * oldest-undelivered line again only after the age came back under its threshold, the dead-letter
 * line again only when the count grew). It says "safeguarding routing delayed" and counts only: no
 * tenant, person, grant, message id or case (AGENTS.md: safeguarding notifications carry no child
 * detail). Nothing pages on it.
 */

/** The subscription this watches (services/care/safety/src/modules/read_model/listeners/wiring.listener.ts). */
export const DSL_ROTA_SUBSCRIPTION = "safety-dsl-rota";

/**
 * The `retryPolicy` of the `safety-dsl-rota` Subscription (wiring.ts writes the same literal, which
 * Encore's parser needs; dsl-rota-delivery-model.test.ts pins both). Encore's default would retry
 * 100 times over many hours, so a dead letter came far too late to matter; this one gives up after
 * about an hour, so a grant change that cannot be applied dead-letters (and pages) within the hour.
 *
 * The arithmetic, assuming the delay doubles from `minBackoff` up to `maxBackoff` (Pub/Sub's
 * exponential backoff; the exact curve is the provider's, so "about"):
 *
 *   retry      1    2    3    4    5     6 … 16
 *   waits (s)  10   20   40   80   160   300 each (capped at maxBackoff)
 *
 *   first five retries   10 + 20 + 40 + 80 + 160 = 310 s
 *   then 11 at the cap   11 × 300                = 3300 s
 *   last (17th) attempt  310 + 3300 = 3610 s ≈ 60 min 10 s after the first attempt
 *
 * 15 retries would end at 3310 s (55 min), 17 at 3910 s (65 min); 16 lands nearest the hour.
 */
export const DSL_ROTA_RETRY_POLICY = Object.freeze({
  minBackoff: "10s",
  maxBackoff: "5m",
  maxRetries: 16,
} as const);

/** The retries `safety-dsl-rota` gets before a message dead-letters ({@link DSL_ROTA_RETRY_POLICY}). */
export const DSL_ROTA_MAX_RETRIES = DSL_ROTA_RETRY_POLICY.maxRetries;

/** A duration written the way Encore's `retryPolicy` takes it ("10s", "5m", "1h") in ms. */
export function durationMs(d: string): number {
  const m = /^(\d+)(ms|s|m|h)$/.exec(d);
  if (!m) throw new Error(`not a duration: ${d}`);
  const unit = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000 }[m[2] as "ms" | "s" | "m" | "h"];
  return Number(m[1]) * unit;
}

/**
 * The wait before each retry (ms), doubling from `minBackoff` and capped at `maxBackoff`, and when
 * the last allowed attempt lands after the first (their sum).
 */
export function retrySchedule(policy: {
  minBackoff: string;
  maxBackoff: string;
  maxRetries: number;
}): { waitsMs: number[]; lastAttemptAfterMs: number } {
  const min = durationMs(policy.minBackoff);
  const max = durationMs(policy.maxBackoff);
  const waitsMs: number[] = [];
  for (let n = 0; n < policy.maxRetries; n++) waitsMs.push(Math.min(min * 2 ** n, max));
  return { waitsMs, lastAttemptAfterMs: waitsMs.reduce((a, b) => a + b, 0) };
}

/** The thresholds: configuration, not secrets. Crossed means strictly greater than. */
export interface DslRotaDeliveryThresholds {
  /** Alert when the oldest undelivered message is older than this (ms). */
  oldestUndeliveredMs: number;
  /** Alert when more messages than this have dead-lettered. */
  deadLetters: number;
  /**
   * Unhealthy (the canary withholds its ping) when more messages than this are retrying after a
   * failed attempt. 0: any grant change failing right now. A one-off failure that the next retry
   * (10 s later) handles costs at most one withheld ping, which the heartbeat's grace absorbs.
   */
  retryingMessages: number;
}

/** The defaults (CTO, promotion #7): oldest older than 10 minutes, any dead letter, any retry. */
export const DSL_ROTA_DELIVERY_THRESHOLDS: Readonly<DslRotaDeliveryThresholds> = Object.freeze({
  oldestUndeliveredMs: 10 * 60_000,
  deadLetters: 0,
  retryingMessages: 0,
});

/** The check cron runs this often (Encore `every`). */
export const DSL_ROTA_CHECK_EVERY = "1m";

/** The log line the Better Stack log alert matches (betterstack.json `logAlerts`). */
export const DSL_ROTA_DELAYED_LOG = "safety.dsl_rota_routing_delayed";

/** The only words the incident carries. */
export const DSL_ROTA_DELAYED_SUMMARY = "safeguarding routing delayed";

/** At most this many retrying messages are kept (the oldest win); a real backlog is far smaller. */
export const PENDING_LIMIT = 50;

/**
 * A retrying entry older than this is ignored and dropped: by then its message has dead-lettered
 * (the last attempt lands about an hour after the first, {@link DSL_ROTA_RETRY_POLICY}, plus the
 * attempts themselves and any wait before the first), and a lost "handled" write must not hold
 * the canary down for longer than this.
 */
export const PENDING_MAX_AGE_MS = 2 * 60 * 60_000;

/** A message the subscriber tried and has not handled: its Pub/Sub id and its event time. */
export interface PendingEntry {
  /** The Pub/Sub message id (opaque; never a tenant, person or grant id). */
  id: string;
  /** The event's time (ms epoch): `occurredAt`, or the first attempt's time when unreadable. */
  at: number;
}

/**
 * The list after a failed attempt: the message is added once (a retry keeps its first time), and
 * only the `limit` oldest are kept, so the oldest is never pushed out by newer failures. Entries
 * more than {@link PENDING_MAX_AGE_MS} older than `now` are dropped first.
 */
export function addPending(
  list: readonly PendingEntry[] | null | undefined,
  entry: PendingEntry,
  now: number,
  limit: number = PENDING_LIMIT,
): PendingEntry[] {
  const cur = (list ?? []).filter((e) => now - e.at <= PENDING_MAX_AGE_MS);
  const i = cur.findIndex((e) => e.id === entry.id);
  if (i >= 0) {
    if (entry.at < cur[i]!.at) cur[i] = entry;
  } else cur.push(entry);
  return cur
    .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, limit);
}

/** The list after the message was handled or dead-lettered. */
export function removePending(
  list: readonly PendingEntry[] | null | undefined,
  id: string,
): PendingEntry[] {
  return (list ?? []).filter((e) => e.id !== id);
}

/**
 * Whether a failure of this attempt (counted from 1) sends the message to the dead-letter queue:
 * the first attempt plus `maxRetries` retries are allowed. Outside a delivery (null) it is not.
 */
export function willDeadLetter(
  attempt: number | null | undefined,
  maxRetries: number = DSL_ROTA_MAX_RETRIES,
): boolean {
  return typeof attempt === "number" && attempt >= maxRetries + 1;
}

/** The event time (ms epoch) of a message from its `occurredAt`, or `fallback` when unreadable. */
export function messageTime(occurredAt: unknown, fallback: number): number {
  if (typeof occurredAt !== "string") return fallback;
  const at = Date.parse(occurredAt);
  return Number.isNaN(at) ? fallback : at;
}

/** What the check reads: two numbers, nothing else. */
export interface DslRotaDeliveryReading {
  /** Age (ms) of the oldest undelivered message, or null when nothing is undelivered. */
  oldestUndeliveredMs: number | null;
  /** Messages dead-lettered (within the counter's retention). */
  deadLetters: number;
}

/**
 * The reading from the stored facts: the oldest retrying message's age, or the age a message
 * already had when it arrived (kept briefly by the subscriber), whichever is larger. An event time
 * in the future (clock skew) counts as age 0; an entry past {@link PENDING_MAX_AGE_MS} is ignored.
 */
export function deliveryReading(
  pending: readonly PendingEntry[] | null | undefined,
  lateArrivalMs: number | null | undefined,
  deadLetters: number | null | undefined,
  now: number,
): DslRotaDeliveryReading {
  let oldest: number | null = null;
  for (const e of pending ?? []) {
    const age = Math.max(0, now - e.at);
    if (age > PENDING_MAX_AGE_MS) continue;
    if (oldest === null || age > oldest) oldest = age;
  }
  if (typeof lateArrivalMs === "number" && lateArrivalMs > 0)
    oldest = oldest === null ? lateArrivalMs : Math.max(oldest, lateArrivalMs);
  return {
    oldestUndeliveredMs: oldest,
    deadLetters: typeof deadLetters === "number" && deadLetters > 0 ? Math.floor(deadLetters) : 0,
  };
}

/** How many messages are retrying after a failed attempt (entries past the max age ignored). */
export function retryingCount(
  pending: readonly PendingEntry[] | null | undefined,
  now: number,
): number {
  return (pending ?? []).filter((e) => now - e.at <= PENDING_MAX_AGE_MS).length;
}

/** Why the rota's routing is not healthy (the canary withholds its ping). */
export type DslRotaUnhealthyReason = "routing_delayed" | "failed_attempts" | "dead_letter";

/**
 * The rota's routing health, as the internal read `GET /internal/safety/dsl-rota-delivery/health`
 * answers it to the Pub/Sub canary: a yes / no, the reasons and three counts. Tenant-free; no
 * message id, person, grant or case.
 */
export interface DslRotaHealth {
  healthy: boolean;
  reasons: DslRotaUnhealthyReason[];
  /** Whole minutes, rounded down; null when nothing is undelivered. */
  oldestUndeliveredMinutes: number | null;
  retryingMessages: number;
  deadLetters: number;
}

/**
 * Healthy only when all three hold: no delay past its limit, no more messages retrying than the
 * limit, and no more dead letters than the limit (0: any dead letter, until an operator clears the
 * count after the replay, apps/academorix/docs/src/internal/runbooks/incident.md §5b). Unlike the log line it is not deduped: it
 * says how things are now, on every read.
 */
export function dslRotaHealth(
  reading: DslRotaDeliveryReading,
  retrying: number,
  thresholds: DslRotaDeliveryThresholds = DSL_ROTA_DELIVERY_THRESHOLDS,
): DslRotaHealth {
  const reasons: DslRotaUnhealthyReason[] = [];
  if (
    reading.oldestUndeliveredMs !== null &&
    reading.oldestUndeliveredMs > thresholds.oldestUndeliveredMs
  )
    reasons.push("routing_delayed");
  const retryingMessages = Number.isFinite(retrying) && retrying > 0 ? Math.floor(retrying) : 0;
  if (retryingMessages > thresholds.retryingMessages) reasons.push("failed_attempts");
  if (reading.deadLetters > thresholds.deadLetters) reasons.push("dead_letter");
  return {
    healthy: reasons.length === 0,
    reasons,
    oldestUndeliveredMinutes:
      reading.oldestUndeliveredMs === null
        ? null
        : Math.floor(reading.oldestUndeliveredMs / 60_000),
    retryingMessages,
    deadLetters: reading.deadLetters,
  };
}

export type DslRotaDelayReason = "oldest_undelivered" | "dead_letter";

/** What was already raised: the dedupe mark the check keeps between ticks. */
export interface DslRotaRaisedMark {
  /** The oldest-undelivered alert was raised and the age has not come back under the threshold. */
  oldestRaised: boolean;
  /** The dead-letter count the last dead-letter alert (or the last tick) saw. */
  deadLetters: number;
}

export const NO_MARK: Readonly<DslRotaRaisedMark> = Object.freeze({
  oldestRaised: false,
  deadLetters: 0,
});

/**
 * One tick: which alerts to raise now, and the mark to keep. The oldest-undelivered alert is
 * raised when the age crosses the threshold and not again until it came back under it. The
 * dead-letter alert is raised when the count is over the threshold AND grew since the last tick,
 * so one dead letter raises once, not on every tick; a count that shrank (the counter expired)
 * lowers the mark, so a later dead letter raises again.
 */
export function evaluateDelivery(
  reading: DslRotaDeliveryReading,
  mark: DslRotaRaisedMark | null | undefined,
  thresholds: DslRotaDeliveryThresholds = DSL_ROTA_DELIVERY_THRESHOLDS,
): { raise: DslRotaDelayReason[]; next: DslRotaRaisedMark } {
  const kept = mark ?? NO_MARK;
  const raise: DslRotaDelayReason[] = [];
  const oldestOver =
    reading.oldestUndeliveredMs !== null &&
    reading.oldestUndeliveredMs > thresholds.oldestUndeliveredMs;
  if (oldestOver && !kept.oldestRaised) raise.push("oldest_undelivered");
  if (reading.deadLetters > thresholds.deadLetters && reading.deadLetters > kept.deadLetters)
    raise.push("dead_letter");
  return { raise, next: { oldestRaised: oldestOver, deadLetters: reading.deadLetters } };
}

/** Whether the mark changed (the check writes it only then). */
export function markChanged(
  a: DslRotaRaisedMark | null | undefined,
  b: DslRotaRaisedMark,
): boolean {
  const k = a ?? NO_MARK;
  return k.oldestRaised !== b.oldestRaised || k.deadLetters !== b.deadLetters;
}

/** The incident's fields: fixed words, the subscription name, the reasons and two counts. */
export interface DslRotaDelayIncident {
  summary: typeof DSL_ROTA_DELAYED_SUMMARY;
  subscription: typeof DSL_ROTA_SUBSCRIPTION;
  reasons: DslRotaDelayReason[];
  /** Whole minutes, rounded down; null when nothing is undelivered. */
  oldestUndeliveredMinutes: number | null;
  deadLetters: number;
}

/**
 * The incident payload. It is built from the reading's two numbers only, so no tenant, person,
 * grant, message id or case can reach it.
 */
export function delayIncident(
  reading: DslRotaDeliveryReading,
  reasons: readonly DslRotaDelayReason[],
): DslRotaDelayIncident {
  return {
    summary: DSL_ROTA_DELAYED_SUMMARY,
    subscription: DSL_ROTA_SUBSCRIPTION,
    reasons: [...reasons],
    oldestUndeliveredMinutes:
      reading.oldestUndeliveredMs === null
        ? null
        : Math.floor(reading.oldestUndeliveredMs / 60_000),
    deadLetters: reading.deadLetters,
  };
}

/** Where the subscriber keeps its facts (the cache in production, a map in tests). */
export interface DeliveryStore {
  /** The message failed and will be retried. */
  addPending(entry: PendingEntry): Promise<void>;
  /** The message was handled or dead-lettered. */
  removePending(id: string): Promise<void>;
  /** One more message dead-lettered. */
  countDeadLetter(): Promise<void>;
  /** A message arrived already this old (ms); the store keeps the largest, briefly. */
  noteLateArrival(ageMs: number): Promise<void>;
}

/** The delivery being handled: its Pub/Sub id and attempt, or null outside a delivery (a test). */
export interface DeliveryMeta {
  messageId: string;
  attempt: number;
}

/** A value-free log for a store that could not be written (the delivery itself goes on). */
export type DeliveryMonitorLog = (code: string, fields: { step: string }) => void;

/**
 * Runs the subscriber's handler and records what the monitor needs. The handler's answer is
 * untouched: a failure is thrown on (so Pub/Sub retries it), and a store failure is logged and
 * never fails or delays the rota update beyond its own call. A first attempt that succeeds writes
 * nothing (only a late arrival is noted), so the common path costs no cache write.
 */
export async function trackDelivery(
  meta: DeliveryMeta | null,
  eventAt: number,
  run: () => Promise<void>,
  deps: {
    store: DeliveryStore;
    log: DeliveryMonitorLog;
    now?: () => number;
    thresholds?: DslRotaDeliveryThresholds;
    maxRetries?: number;
  },
): Promise<void> {
  const now = deps.now ?? Date.now;
  const thresholds = deps.thresholds ?? DSL_ROTA_DELIVERY_THRESHOLDS;
  const safe = async (step: string, op: () => Promise<void>) => {
    try {
      await op();
    } catch {
      deps.log("dsl_rota_delivery_monitor_store_failed", { step });
    }
  };
  const age = now() - eventAt;
  if (age > thresholds.oldestUndeliveredMs)
    await safe("late", () => deps.store.noteLateArrival(age));
  try {
    await run();
  } catch (e) {
    if (meta) {
      if (willDeadLetter(meta.attempt, deps.maxRetries ?? DSL_ROTA_MAX_RETRIES)) {
        await safe("remove", () => deps.store.removePending(meta.messageId));
        await safe("dead-letter", () => deps.store.countDeadLetter());
      } else
        await safe("pending", () => deps.store.addPending({ id: meta.messageId, at: eventAt }));
    }
    throw e;
  }
  if (meta && meta.attempt > 1)
    await safe("remove", () => deps.store.removePending(meta.messageId));
}
