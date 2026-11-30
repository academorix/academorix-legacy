/**
 * The pure part of `GET /health/payments-webhook` (ACA-2933; no Encore imports, so it unit-tests
 * without the daemon): turns three facts about the Stripe webhook into the public answer.
 *
 *   database  the commerce database answers (where every verified event is recorded)
 *   signing   both webhook endpoints (platform and Connect) can verify a signature: without one,
 *             every event is refused (503) and Stripe keeps retrying
 *   events    no recorded event has stayed unfinished past `WEBHOOK_STUCK_MS`
 *
 * The answer is words and a time: no count, event id, type, tenant, amount or secret value.
 */

export type DatabaseCheck = "ok" | "fail";
export type SigningCheck = "ok" | "missing";
export type EventsCheck = "ok" | "stuck" | "unknown";

/** The public answer: ok / degraded, three words and a time. */
export interface PaymentsWebhookHealth {
  ok: boolean;
  status: "ok" | "degraded";
  checks: { database: DatabaseCheck; signing: SigningCheck; events: EventsCheck };
  checkedAt: string;
}

/**
 * A recorded event still unfinished after this is stuck. The handler deliberately leaves an event
 * unfinished for up to 6 hours while the payment row or dispute it needs is not visible yet
 * (webhook.ts, RETRY_WINDOW_MS), so the line sits one hour past that window.
 */
export const WEBHOOK_STUCK_MS = 7 * 60 * 60_000;
/** A monitor cannot make the check query the database more often than this. */
export const WEBHOOK_CACHE_MS = 15_000;

/** What the probe found; `stuckEvents` is null when the database did not answer. */
export interface WebhookFacts {
  database: boolean;
  signing: boolean;
  stuckEvents: number | null;
}

/** The answer from the facts: ok only when all three hold. */
export function paymentsWebhookHealth(f: WebhookFacts, now: number): PaymentsWebhookHealth {
  const database: DatabaseCheck = f.database ? "ok" : "fail";
  const signing: SigningCheck = f.signing ? "ok" : "missing";
  const events: EventsCheck =
    !f.database || f.stuckEvents === null ? "unknown" : f.stuckEvents > 0 ? "stuck" : "ok";
  const ok = database === "ok" && signing === "ok" && events === "ok";
  return {
    ok,
    status: ok ? "ok" : "degraded",
    checks: { database, signing, events },
    checkedAt: new Date(now).toISOString(),
  };
}

/** The probe's parts, injected so the composition tests without a database. */
export interface WebhookProbes {
  /** Count of recorded events unfinished for longer than `WEBHOOK_STUCK_MS`; throws when down. */
  stuckEvents: () => Promise<number>;
  /** Whether both endpoints hold a signing secret (a boolean, never the value). */
  signing: () => boolean;
}

/** Runs the probes once. A database error is a "fail", never a rejection. */
export async function checkPaymentsWebhook(
  probes: WebhookProbes,
  now: number,
): Promise<PaymentsWebhookHealth> {
  let stuck: number | null = null;
  let database = true;
  try {
    stuck = await probes.stuckEvents();
  } catch {
    database = false;
  }
  let signing = false;
  try {
    signing = probes.signing();
  } catch {
    signing = false;
  }
  return paymentsWebhookHealth({ database, signing, stuckEvents: stuck }, now);
}

/** One in-memory answer per instance, reused for `WEBHOOK_CACHE_MS`; concurrent callers share it. */
export function cachedPaymentsWebhookCheck(
  probes: WebhookProbes,
  clock: () => number = Date.now,
): () => Promise<PaymentsWebhookHealth> {
  let held: { at: number; value: Promise<PaymentsWebhookHealth> } | null = null;
  return () => {
    const now = clock();
    if (held && now - held.at < WEBHOOK_CACHE_MS) return held.value;
    const value = checkPaymentsWebhook(probes, now);
    held = { at: now, value };
    return value;
  };
}
