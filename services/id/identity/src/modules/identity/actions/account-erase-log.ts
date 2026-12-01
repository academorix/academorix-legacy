/*
 * ACA-2557: the log line the hourly erase sweep (account-erase-job.ts) writes when it cannot erase
 * one deleted account. Its own file with no Encore runtime, so plain vitest checks it against the
 * Better Stack log alert (account-erase-log.test.ts).
 */

/**
 * The message of the error line the sweep logs when erasing one account fails (fields: userId,
 * error). The transaction rolled back and nothing was published; the next hourly run tries again.
 * The Better Stack log alert matches on it (`logAlerts` in infra/platform/config/betterstack.json)
 * and pages the same on-call as the subscribers' dead-letter alert (`ACCOUNT_ERASED_DEAD_LETTER_LOG`,
 * lib/account-erased-policy.ts); what to do: apps/academorix/docs/src/internal/runbooks/incident.md §5.
 */
export const ACCOUNT_ERASE_FAILED_LOG = "identity.account_erase_failed";
