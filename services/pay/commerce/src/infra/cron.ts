// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { purgeGuestContacts } from "../modules/commerce/actions/guest-invoice.action";
import {
  creditExpiryDaily,
  dunningDaily,
  fxBackfillDaily,
  moveSettingsToRegistry,
  reconcileDaily,
  runZatcaSubmissions,
  unitExpiryDaily,
} from "../modules/commerce/actions/internal.action";
import { sweepCommerceJobInputs } from "../modules/commerce/actions/job-inputs.action";
import { relayOutbox } from "../modules/commerce/actions/outbox.action";
import { retentionSweep } from "../modules/commerce/actions/retention.action";
import { sweepUnresolvedReservations } from "../modules/entitlements/actions/exceptions.action";
import { sweepFundingHolds } from "../modules/entitlements/actions/funding.action";

export const _guestContactsPurge = new CronJob("commerce-guest-contacts-purge", {
  title: "Delete guest invoice contact addresses past their retention",
  schedule: "40 1 * * *",
  endpoint: purgeGuestContacts,
});

export const _dunning = new CronJob("commerce-dunning", {
  title: "Membership billing + dunning (reminders, autopay retries, final notice, suspension)",
  schedule: "0 5 * * *",
  endpoint: dunningDaily,
});

export const _creditExpiry = new CronJob("commerce-credit-expiry", {
  title: "Expire wallet credit past its last day (breakage posting)",
  schedule: "15 0 * * *",
  endpoint: creditExpiryDaily,
});

export const _unitExpiry = new CronJob("commerce-unit-expiry", {
  title: "Expire session units past their last day; 7- and 1-day expiry notices",
  schedule: "20 0 * * *",
  endpoint: unitExpiryDaily,
});

export const _zatcaSubmit = new CronJob("commerce-zatca-submit", {
  title: "ZATCA Phase 2: clear (B2B) / report (B2C) signed invoices, with retries",
  every: "5m",
  endpoint: runZatcaSubmissions,
});

export const _reconcile = new CronJob("commerce-reconcile", {
  title: "Stripe ↔ ledger reconciliation of each academy's connected account",
  schedule: "30 4 * * *",
  endpoint: reconcileDaily,
});

export const _fxBackfill = new CronJob("commerce-fx-backfill", {
  title: "Convert invoices, payments and refunds that have no frozen reporting-currency rate",
  schedule: "40 4 * * *",
  endpoint: fxBackfillDaily,
});

export const _settingsMove = new CronJob("commerce-settings-move", {
  title: "Copy any not-yet-moved commerce settings row into the Settings Service",
  schedule: "17 * * * *",
  endpoint: moveSettingsToRegistry,
});

export const _jobInputsSweep = new CronJob("commerce-job-inputs-sweep", {
  title: "Delete queued-job input (may hold personal data) a day after its last use",
  every: "1h",
  endpoint: sweepCommerceJobInputs,
});

export const _relay = new CronJob("commerce-outbox-relay", {
  title: "Relay commerce's audit + domain events left in the outbox",
  every: "1m",
  endpoint: relayOutbox,
});

export const _retentionSweep = new CronJob("commerce-retention-sweep", {
  title:
    "Purge an erased academy's ledger and financial records once retention.financial.years have passed since the end of each record's VAT period",
  every: "24h",
  endpoint: retentionSweep,
});

export const _unresolvedSweep = new CronJob("commerce-unresolved-reservations", {
  title: "Queue reservations still waiting 24 h after their session ended",
  every: "1h",
  endpoint: sweepUnresolvedReservations,
});

export const _fundingHolds = new CronJob("commerce-funding-holds", {
  title: "Release booking funding holds nobody confirmed",
  every: "1m",
  endpoint: sweepFundingHolds,
});
