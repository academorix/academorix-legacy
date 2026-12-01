/*
 * Better Stack heartbeats (launch item): a service pings its heartbeat URL while a path it owns is
 * healthy, and Better Stack alerts when the pings stop. The URL is a secret set by a human in
 * production only; it is read through `readAppSecret` by the caller and passed in here.
 *
 * No Encore imports, so it unit-tests without the daemon (the caller passes Encore's `warn`).
 *
 *   - Unset or empty URL: skip silently (local, test, staging).
 *   - One GET, 5 s timeout, one attempt, never retried: the next cron run is the retry.
 *   - Sends nothing but the request itself: no header, query or body of ours, no PII.
 *   - The URL is never logged or returned. A failure logs a value-free code and `{ beat, status }`.
 */

/**
 * Every heartbeat the backend pings. The first three watch a whole path; the rest (ACA-2933) are
 * the critical crons, each pinged by `runThenBeat` after a run that finished, and the Pub/Sub
 * canary's delivery (platform/config/src/modules/config/actions/pubsub-canary.ts).
 */
export type HeartbeatBeat =
  | "notifications"
  | "emergency"
  | "scheduler"
  | "late-pickups"
  | "commerce-relay"
  | "reconcile"
  | "account-erase"
  | "medical-flags"
  | "messaging-retention"
  | "pubsub-canary";
export type HeartbeatFailure = number | "timeout" | "network";
export type HeartbeatResult = "skipped" | "ok" | "failed";
export type HeartbeatLog = (
  code: string,
  fields: { beat: HeartbeatBeat; status: HeartbeatFailure },
) => void;

export const HEARTBEAT_TIMEOUT_MS = 5_000;

/** Notifications: a delivery or workflow-outbox row pending longer than this is a stuck path. */
export const DELIVERY_STUCK_MS = 10 * 60_000;
/** Emergency alerts: a stored alert whose hand-off has not finished after this is a stuck path. */
export const EMERGENCY_STUCK_MS = 2 * 60_000;
/**
 * An alert older than this and still unfinished is abandoned by staff (they can Discard / Close it),
 * not a live fan-out: it must not hold the heartbeat down for ever.
 */
export const EMERGENCY_LOOKBACK_MS = 24 * 60 * 60_000;

/** Rows stuck pending in the notifications service (counts only; see `notificationsBacklog`). */
export interface DeliveryBacklog {
  /** Queued, non-digest deliveries whose send time passed more than 10 min ago. */
  queuedLate: number;
  /** Failed deliveries whose retry was due more than 10 min ago. */
  retryLate: number;
  /** Deliveries left `sending` for more than 10 min (a crashed worker; reaped at 30 min). */
  sendingStale: number;
  /** Workflow outbox rows not published for more than 10 min. */
  outboxUnpublished: number;
}

/** The delivery path is healthy only when nothing is stuck. */
export function deliveryPathHealthy(b: DeliveryBacklog): boolean {
  return b.queuedLate + b.retryLate + b.sendingStale + b.outboxUnpublished === 0;
}

/**
 * Emergency fan-out is ready only when no stored alert is stuck mid hand-off and no recipient of
 * the last 24 hours is "not delivered" without having acknowledged (ACA-2242, CTO ruling 25 Nov).
 */
export function emergencyPathReady(b: { handoffStuck: number; notDelivered?: number }): boolean {
  return b.handoffStuck === 0 && (b.notDelivered ?? 0) === 0;
}

/** True when something pending since `since` (ms epoch) has waited longer than `limitMs`. */
export function pendingTooLong(since: number | null, now: number, limitMs: number): boolean {
  return since !== null && now - since > limitMs;
}

/**
 * GET the heartbeat URL once. Never throws; returns `skipped` (no URL), `ok` (2xx) or `failed`
 * (after logging `heartbeat_ping_failed` with the beat and a status / "timeout" / "network").
 */
export async function pingHeartbeat(
  beat: HeartbeatBeat,
  url: string | undefined,
  log: HeartbeatLog,
  fetchImpl: typeof fetch = fetch,
): Promise<HeartbeatResult> {
  const target = url?.trim();
  if (!target) return "skipped";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEARTBEAT_TIMEOUT_MS);
  try {
    const res = await fetchImpl(target, { method: "GET", signal: controller.signal });
    // Only the status matters; drop the body without reading it.
    void res.body?.cancel().catch(() => undefined);
    if (res.status >= 200 && res.status < 300) return "ok";
    log("heartbeat_ping_failed", { beat, status: res.status });
    return "failed";
  } catch (e) {
    // The error text can carry the URL: only its name decides the code.
    const aborted = e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError");
    log("heartbeat_ping_failed", { beat, status: aborted ? "timeout" : "network" });
    return "failed";
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A critical cron's heartbeat (ACA-2933): run the cron's work, then ping only when the work
 * finished without throwing. A throw is passed on untouched (Encore records the failed run) and
 * nothing is pinged, so Better Stack sees the pings stop. The ping never throws and its result does
 * not change the cron's answer. Unset URL: the work runs, nothing is pinged.
 */
export async function runThenBeat<T>(
  beat: HeartbeatBeat,
  url: string | undefined,
  log: HeartbeatLog,
  work: () => Promise<T>,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const out = await work();
  await pingHeartbeat(beat, url, log, fetchImpl);
  return out;
}
