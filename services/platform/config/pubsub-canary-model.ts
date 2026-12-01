/**
 * The pure part of the Pub/Sub delivery canary (ACA-2933; no Encore imports, so it unit-tests
 * without the daemon): the canary event, what the subscriber keeps, and the public answer of
 * `GET /health/pubsub` (pubsub-canary.ts).
 *
 * Every 5 minutes a cron publishes one canary event on the `monitoring-canary` topic; its
 * subscriber keeps the publish time of the newest canary it was handed. The topic is fine while
 * that newest delivered canary was published at most `CANARY_STALE_MS` ago. The event is a version
 * and a time only: no tenant, person, id or secret.
 */

/** The canary event: a version and the moment it was published. */
export interface CanaryPingV1 {
  version: 1;
  /** ISO time of the publish. */
  sentAt: string;
}

export type CanaryState = "ok" | "stale" | "unknown";
export type StoreCheck = "ok" | "fail";

/** The public answer of `GET /health/pubsub`: two words and a time, nothing about the app. */
export interface PubsubHealth {
  ok: boolean;
  status: "ok" | "degraded";
  checks: { pubsub: CanaryState; store: StoreCheck };
  checkedAt: string;
}

/** The cron publishes a canary this often (Encore `every`). */
export const CANARY_EVERY = "5m";
/** Three missed canaries: the topic counts as stale once its newest delivery is older than this. */
export const CANARY_STALE_MS = 15 * 60_000;
/** A monitor cannot make the check read the store more often than this. */
export const CANARY_CACHE_MS = 15_000;

/** The canary to publish now. */
export function canaryPing(now: number): CanaryPingV1 {
  return { version: 1, sentAt: new Date(now).toISOString() };
}

/** The publish time (ms epoch) of a delivered canary, or null when it is not one of ours. */
export function canarySentAt(msg: unknown): number | null {
  if (typeof msg !== "object" || msg === null) return null;
  const m = msg as Partial<CanaryPingV1>;
  if (m.version !== 1 || typeof m.sentAt !== "string") return null;
  const at = Date.parse(m.sentAt);
  return Number.isNaN(at) ? null : at;
}

/**
 * What the subscriber keeps after a delivery: the newer of the two publish times. Pub/Sub can hand
 * an old canary over after a newer one (a redelivery), which must not move the mark back.
 */
export function newestDelivery(kept: number | null | undefined, sentAt: number): number {
  return kept === null || kept === undefined || sentAt > kept ? sentAt : kept;
}

/**
 * The topic's state from the newest delivered canary's publish time. Nothing kept (a fresh
 * environment, or the 30-day expiry) is unknown, never a failure; a publish time in the future
 * (clock skew between instances) counts as fresh.
 */
export function canaryState(newest: number | null | undefined, now: number): CanaryState {
  if (newest === null || newest === undefined || Number.isNaN(newest)) return "unknown";
  return now - newest <= CANARY_STALE_MS ? "ok" : "stale";
}

/**
 * Whether this delivery is on time: a canary that arrived inside the stale window. A backlog
 * flushed after an outage must not make the heartbeat look healthy while the canaries it carries
 * are old.
 */
export function deliveryOnTime(sentAt: number, now: number): boolean {
  return now - sentAt <= CANARY_STALE_MS;
}

/**
 * What the canary learnt about safeguarding routing (safety's internal read of the
 * `safety-dsl-rota` delivery state, counts only): healthy or not, or "fail" when it could not be
 * read in time.
 */
export type RotaRouting = { healthy: boolean } | "fail";

/** How long the canary waits for safety's answer before it counts as "fail". */
export const ROTA_READ_TIMEOUT_MS = 3_000;

/** Why a ping was withheld (the value-free warn line `pubsub_canary_ping_withheld`). */
export type WithheldReason = "late" | "dsl_rota_unhealthy" | "dsl_rota_unreadable";

/**
 * Whether the subscriber pings the heartbeat `BetterStackHeartbeatPubsubCanary` (CTO ruling,
 * promotion #7 r2): only when BOTH hold, (i) the canary arrived on time and (ii) the
 * `safety-dsl-rota` routing is healthy (no delay, retry or dead letter past its limit). An
 * unreadable rota state withholds the ping too: the canary cannot vouch for what it could not
 * read. Either way the heartbeat's grace runs out and Better Stack opens the incident (about 15
 * minutes). `withheld` is null when it pings.
 */
export function canaryPingDecision(
  sentAt: number,
  now: number,
  routing: RotaRouting | null,
): { ping: boolean; withheld: WithheldReason | null } {
  if (!deliveryOnTime(sentAt, now)) return { ping: false, withheld: "late" };
  if (routing === null || routing === "fail")
    return { ping: false, withheld: "dsl_rota_unreadable" };
  if (!routing.healthy) return { ping: false, withheld: "dsl_rota_unhealthy" };
  return { ping: true, withheld: null };
}

/**
 * The answer. `stored` is the newest delivery read from the store, or "fail" when the store could
 * not be read (then the canary state is unknown and the answer degraded). Unknown alone is ok.
 */
export function pubsubHealth(stored: number | null | "fail", now: number): PubsubHealth {
  const store: StoreCheck = stored === "fail" ? "fail" : "ok";
  const pubsub = stored === "fail" ? "unknown" : canaryState(stored, now);
  const ok = store === "ok" && pubsub !== "stale";
  return {
    ok,
    status: ok ? "ok" : "degraded",
    checks: { pubsub, store },
    checkedAt: new Date(now).toISOString(),
  };
}

/** One in-memory answer per instance, reused for `CANARY_CACHE_MS`; concurrent callers share it. */
export function cachedPubsubHealth(
  read: () => Promise<number | null>,
  clock: () => number = Date.now,
): () => Promise<PubsubHealth> {
  let held: { at: number; value: Promise<PubsubHealth> } | null = null;
  return () => {
    const now = clock();
    if (held && now - held.at < CANARY_CACHE_MS) return held.value;
    const value = Promise.resolve()
      .then(read)
      .then(
        (stored) => pubsubHealth(stored, now),
        () => pubsubHealth("fail", now),
      );
    held = { at: now, value };
    return value;
  };
}
