import { currentRequest } from "encore.dev";
import { error } from "encore.dev/log";

/*
 * ACA-2557 (Legal v2.2: an account is fully erased within 30 days of the request). identity erases
 * the account 2 days before the deadline (`ERASE_MARGIN_DAYS`, platform/identity/account-erase-job.ts)
 * and publishes `account-erased`; every service holding a copy then clears it, through the
 * subscriptions in {@link ACCOUNT_ERASED_SUBSCRIPTIONS} (seventeen, in fourteen services). Encore's
 * default retry (up to 100 tries, backing off to 10 minutes) could run on for most of a day, so
 * every `account-erased` subscription retries on this explicit policy instead, and logs the alert
 * {@link ACCOUNT_ERASED_DEAD_LETTER_LOG} when its last attempt fails, before the message
 * dead-letters. The Better Stack log alert on that line pages the on-call (`logAlerts` in
 * infra/platform/config/betterstack.json; live once the backend's logs reach Better Stack,
 * docs/runbooks/incident.md §1; what to do: §5).
 */

/**
 * The retry policy of every `account-erased` subscription. Encore reads a subscription's
 * `retryPolicy` from its source, so each subscription writes these values out literally;
 * account-erased-retry.test.ts checks that every copy equals this one.
 */
export const ACCOUNT_ERASED_RETRY = {
  minBackoff: "10s",
  maxBackoff: "10m",
  maxRetries: 20,
} as const;

/** The subscriptions to `account-erased`, by name (account-erased-retry.test.ts finds them all). */
export const ACCOUNT_ERASED_SUBSCRIPTIONS = [
  "people-account-erased",
  "workforce-account-erased",
  "medical-account-erased",
  "safety-account-erased",
  "mediaday-account-erased",
  "community-account-erasure",
  "marketing-site-ops-erased",
  "messaging-account-erased",
  "assistant-account-erased",
  "reports-account-erased",
  "commerce-account-erased",
  "ai-account-erased",
  "notifications-account-erased",
  "marketing-site-asks-erased",
  "tenancy-domain-account-erased",
  "tenancy-requirements-account-erased",
  "tenancy-staff-photo-account-erased",
] as const;

/**
 * The message of the error line a failed last attempt logs (fields: subscription, userId, error).
 * The Better Stack log alert matches on it; infra/platform/config/betterstack.json names it.
 */
export const ACCOUNT_ERASED_DEAD_LETTER_LOG = "identity.account_erased_dead_letter";

/** A generous upper bound on one handler attempt (ack deadline, a slow database). */
export const ATTEMPT_ALLOWANCE_MS = 10 * 60_000;

const UNIT_MS = { s: 1_000, m: 60_000, h: 3_600_000 } as const;

/** Milliseconds of an Encore duration string such as "10s", "10m" or "6h". */
export function durationMs(d: string): number {
  const m = /^(\d+)(s|m|h)$/.exec(d);
  if (!m) throw new Error(`not a duration: ${d}`);
  const unit = m[2] === "s" ? UNIT_MS.s : m[2] === "m" ? UNIT_MS.m : UNIT_MS.h;
  return Number(m[1]) * unit;
}

/**
 * The longest a subscriber can take, from the first delivery to the end of its last attempt, on
 * a policy: every wait at the longest backoff and every attempt at {@link ATTEMPT_ALLOWANCE_MS}.
 * About seven hours for {@link ACCOUNT_ERASED_RETRY}.
 */
export function retryBudgetMs(policy: { maxBackoff: string; maxRetries: number }): number {
  return (
    policy.maxRetries * durationMs(policy.maxBackoff) +
    (policy.maxRetries + 1) * ATTEMPT_ALLOWANCE_MS
  );
}

/** True for the last delivery attempt a policy allows (attempts count from 1). */
export function isLastAttempt(attempt: number | null, policy: { maxRetries: number }): boolean {
  return attempt !== null && attempt >= policy.maxRetries + 1;
}

/** The attempt number of the Pub/Sub delivery being handled, or null outside one. */
function deliveryAttempt(): number | null {
  const req = currentRequest();
  return req && req.type === "pubsub-message" ? req.deliveryAttempt : null;
}

/**
 * Runs an `account-erased` handler. A failure is thrown on (so Encore retries it); on the last
 * attempt it first logs the alert {@link ACCOUNT_ERASED_DEAD_LETTER_LOG} (the on-call's page), so
 * a message that would otherwise dead-letter quietly is re-driven before the 30-day deadline.
 */
export async function alertOnLastAttempt(
  subscription: (typeof ACCOUNT_ERASED_SUBSCRIPTIONS)[number],
  userId: string,
  run: () => Promise<unknown>,
): Promise<void> {
  try {
    await run();
  } catch (e) {
    if (isLastAttempt(deliveryAttempt(), ACCOUNT_ERASED_RETRY))
      error(ACCOUNT_ERASED_DEAD_LETTER_LOG, { subscription, userId, error: String(e) });
    throw e;
  }
}
