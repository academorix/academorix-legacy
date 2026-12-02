/*
 * ACA-2557: the pure part of the `account-erased` retry and alert policy (no Encore runtime, so
 * plain vitest runs its tests). account-erased-retry.ts applies it in the subscriptions and
 * re-exports it.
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
  "showcase-account-erased",
  "verification-register-account-erased",
  "support-app-requests-account-erased",
  "support-tickets-account-erased",
  "video-allowance-account-erased",
] as const;

/**
 * The message of the error line a failing attempt near the end of the retries logs (fields:
 * subscription, userId, attempt, error). The Better Stack log alert matches on it;
 * infra/platform/config/betterstack.json names it.
 */
export const ACCOUNT_ERASED_DEAD_LETTER_LOG = "identity.account_erased_dead_letter";

/**
 * How many retries before the policy's last one the alert starts: every failure from attempt
 * `maxRetries - ALERT_MARGIN_RETRIES` on logs the alert (attempt 18 of the 21 that
 * {@link ACCOUNT_ERASED_RETRY} allows), so one lost log line or alert still leaves later pages
 * before the message dead-letters. The cost is a few duplicate pages for one member.
 */
export const ALERT_MARGIN_RETRIES = 2;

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

/** The first delivery attempt (counted from 1) whose failure logs the alert, on a policy. */
export function alertFromAttempt(policy: { maxRetries: number }): number {
  return policy.maxRetries - ALERT_MARGIN_RETRIES;
}

/**
 * True when a failure of this delivery attempt logs the alert: every attempt from
 * {@link alertFromAttempt} on, the last one included. Null (outside a delivery) never alerts.
 */
export function shouldAlert(attempt: number | null, policy: { maxRetries: number }): boolean {
  return attempt !== null && attempt >= alertFromAttempt(policy);
}
