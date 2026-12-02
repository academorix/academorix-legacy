import { currentRequest } from "encore.dev";
import { error } from "encore.dev/log";

import {
  ACCOUNT_ERASED_DEAD_LETTER_LOG,
  ACCOUNT_ERASED_RETRY,
  type ACCOUNT_ERASED_SUBSCRIPTIONS,
  shouldAlert,
} from "./account-erased-policy";

export {
  ACCOUNT_ERASED_DEAD_LETTER_LOG,
  ACCOUNT_ERASED_RETRY,
  ACCOUNT_ERASED_SUBSCRIPTIONS,
  ALERT_MARGIN_RETRIES,
  ATTEMPT_ALLOWANCE_MS,
  alertFromAttempt,
  durationMs,
  retryBudgetMs,
  shouldAlert,
} from "./account-erased-policy";

/*
 * ACA-2557 (Legal v2.2: an account is fully erased within 30 days of the request). identity erases
 * the account 2 days before the deadline (`ERASE_MARGIN_DAYS`, platform/identity/account-erase-job.ts)
 * and publishes `account-erased`; every service holding a copy then clears it, through the
 * subscriptions in {@link ACCOUNT_ERASED_SUBSCRIPTIONS} (seventeen, in fourteen services). Encore's
 * default retry (up to 100 tries, backing off to 10 minutes) could run on for most of a day, so
 * every `account-erased` subscription retries on this explicit policy instead
 * (account-erased-policy.ts, the pure part), and logs the alert {@link ACCOUNT_ERASED_DEAD_LETTER_LOG}
 * on every failure from attempt `maxRetries - ALERT_MARGIN_RETRIES` on (18 of 21), before the
 * message dead-letters. The Better Stack log alert on that line pages the on-call (`logAlerts` in
 * infra/platform/config/betterstack.json; live once the backend's logs reach Better Stack,
 * apps/academorix/docs/src/internal/runbooks/incident.md §1; what to do: §5).
 */

/** The attempt number of the Pub/Sub delivery being handled, or null outside one. */
function deliveryAttempt(): number | null {
  const req = currentRequest();
  return req && req.type === "pubsub-message" ? req.deliveryAttempt : null;
}

/**
 * Runs an `account-erased` handler. A failure is thrown on (so Encore retries it); from attempt
 * `maxRetries - ALERT_MARGIN_RETRIES` on ({@link shouldAlert}) it first logs the alert
 * {@link ACCOUNT_ERASED_DEAD_LETTER_LOG} (the on-call's page), every time, so a message that would
 * otherwise dead-letter quietly is re-driven before the 30-day deadline.
 */
export async function alertOnLastAttempt(
  subscription: (typeof ACCOUNT_ERASED_SUBSCRIPTIONS)[number],
  userId: string,
  run: () => Promise<unknown>,
): Promise<void> {
  try {
    await run();
  } catch (e) {
    const attempt = deliveryAttempt();
    if (shouldAlert(attempt, ACCOUNT_ERASED_RETRY))
      error(ACCOUNT_ERASED_DEAD_LETTER_LOG, { subscription, userId, attempt, error: String(e) });
    throw e;
  }
}
