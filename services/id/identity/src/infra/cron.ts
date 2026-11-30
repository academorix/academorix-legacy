// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { eraseDeletedAccounts } from "../modules/account/actions/account-erase-job.action";
import { breachRecheck } from "../modules/identity/actions/breach-check.action";
import { purgeExpiredExportsNow } from "../modules/identity/actions/data-export.action";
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

/** Erase deleted accounts after 30 days (App Store guideline 5.1.1(v)). */
export const _eraseDeletedAccountsDaily = new CronJob("identity-erase-deleted-accounts", {
  title: "Erase accounts older than 30 days after deletion request",
  schedule: "3 2 * * *", // Daily at 02:03 UTC
  endpoint: eraseDeletedAccounts,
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
