// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { sweepAccountMerges } from "../modules/identity/actions/account-merge-ops";
import { breachRecheck } from "../modules/identity/actions/breach-check.action";
import { eraseDeletedAccountsCron } from "../modules/identity/actions/cron-heartbeats";
import { purgeExpiredExportsNow } from "../modules/identity/actions/data-export.action";
import { runMemberRecovery } from "../modules/identity/actions/member-recovery";
import { purgeOAuth } from "../modules/identity/actions/oauth/grants";
import { pendingReconcile } from "../modules/identity/actions/pending-reconcile.action";
import { checkVerifyCodeLength } from "../modules/identity/actions/verify-code-length.action";
import { purgeSecurityEvents } from "../modules/security/events/security-events.event";
import { purgeSignInResidue } from "../modules/sign_in/actions/sign-in-residue.action";
import { sweepSsoDomains } from "../modules/sso/actions/sso.action";

/** Breached-password re-checks queued while the lookup was unavailable (spec 044, 5.4). */
export const _breachRecheckHourly = new CronJob("identity-breach-recheck", {
  title: "Re-check passwords accepted while the breach lookup was unavailable",
  schedule: "17 * * * *",
  endpoint: breachRecheck,
});

/**
 * Erase deleted accounts within 30 days of the request (App Store guideline 5.1.1(v), Legal v2.2).
 * Hourly: an account is erased by the first run after its request is 28 days old, two days before
 * the deadline (account-erase-job.ts). account-erase-job.test.ts fails if this goes back to daily.
 * The endpoint runs the job, then pings the Better Stack heartbeat (cron-heartbeats.ts, ACA-2933).
 */
export const _eraseDeletedAccountsHourly = new CronJob("identity-erase-deleted-accounts", {
  title: "Erase deleted accounts within 30 days of the deletion request",
  schedule: "3 * * * *", // Every hour at :03 UTC
  endpoint: eraseDeletedAccountsCron,
});

/** Re-publish identity.email-verified for verified users still holding a pending membership. */
export const _pendingReconcileHourly = new CronJob("identity-pending-reconcile", {
  title: "Re-publish email-verified for pending memberships of verified users",
  schedule: "41 * * * *",
  endpoint: pendingReconcile,
});

/** ACA-1450: expired sign-in links and codes (`verification`) and Ops request rows are deleted. */
export const _purgeSignInResidueDaily = new CronJob("identity-purge-sign-in-residue", {
  title: "Delete expired sign-in links, codes and Ops sign-in requests",
  schedule: "37 3 * * *",
  endpoint: purgeSignInResidue,
});

/** Spec 057 V.30: an account export's file is deleted once its emailed link has expired. */
export const _purgeExpiredExportsDaily = new CronJob("identity-purge-data-exports", {
  title: "Delete account data export files whose download link has expired",
  schedule: "23 3 * * *",
  endpoint: purgeExpiredExportsNow,
});

/** ACA-721: the SMS Verify code length is read hourly (and at start-up); not six raises an alert. */
export const _verifyCodeLengthHourly = new CronJob("identity-verify-code-length", {
  title: "Check the SMS Verify code length is six",
  schedule: "11 * * * *",
  endpoint: checkVerifyCodeLength,
});

/**
 * ACA-2768: member recovery requests whose wait is over are completed (factors cleared, a 24-hour
 * set-up window), set-up windows that passed are closed, and spent codes are deleted.
 */
export const _memberRecoveryEveryTenMinutes = new CronJob("identity-member-recovery", {
  title: "Complete member recovery requests whose wait is over",
  schedule: "*/10 * * * *",
  endpoint: runMemberRecovery,
});

/**
 * ACA-2777: unfinished merges past their time lapse; an approved Ops-assisted merge past its 72 hours
 * runs (its refusals checked again); an address kept as a merged account's alias goes after 90 days.
 */
export const _accountMergeSweep = new CronJob("identity-account-merge-sweep", {
  title: "Run approved account merges after their 72 hours, lapse old requests, drop old aliases",
  every: "15m",
  endpoint: sweepAccountMerges,
});

export const _purgeSecurityEvents = new CronJob("identity-security-events-purge", {
  title: "Purge security events older than two years",
  every: "24h",
  endpoint: purgeSecurityEvents,
});

export const _ssoDomainSweep = new CronJob("identity-sso-domain-sweep", {
  title: "Re-check single-sign-on email domains",
  every: "24h",
  endpoint: sweepSsoDomains,
});

/** Daily: what ended 30 days ago, and registered clients unused for 30 days with no grant. */
export const _purgeOAuthDaily = new CronJob("identity-oauth-purge", {
  title: "Delete ended OAuth codes, tokens and grants, and unused registered clients",
  schedule: "27 3 * * *",
  endpoint: purgeOAuth,
});
