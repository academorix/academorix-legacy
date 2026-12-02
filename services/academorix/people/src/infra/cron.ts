// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { exportLegacyConsents } from "../modules/athletes/actions/consent-legacy-export";
import { sweepOwedFacts } from "../modules/athletes/actions/facts-sweep.action";
import { runAthleteHandover } from "../modules/athletes/actions/handover";
import { sweepPeopleJobInputs } from "../modules/athletes/actions/job-inputs.action";
import { relayRegistrationKitReversals } from "../modules/crm/actions/registration-kit-outbox";
import { sweep } from "../modules/crm/actions/sweep.action";
import { purgeWebsiteLeads } from "../modules/crm/actions/website-lead.action";

export const _factsSweep = new CronJob("people-facts-sweep", {
  title:
    "Republish athlete snapshots (photo consent, name, status) that were committed but not published",
  every: "2m",
  endpoint: sweepOwedFacts,
});

export const _jobInputsSweep = new CronJob("people-job-inputs-sweep", {
  title: "Delete queued-job input (may hold personal data) a day after its last use",
  every: "1h",
  endpoint: sweepPeopleJobInputs,
});

export const _sweep = new CronJob("people-enrollment-sweep", {
  title: "Expire place offers, auto-offer freed places, complete due transfers",
  every: "5m",
  endpoint: sweep,
});

export const _purgeWebsiteLeads = new CronJob("people-website-leads-purge", {
  title: "Delete unconverted website leads after 12 months",
  schedule: "30 2 * * *",
  endpoint: purgeWebsiteLeads,
});

export const _consentLegacyExport = new CronJob("people-consent-legacy-export", {
  title: "Hand staff-recorded consents to the Consent Centre as legacy paper records (once each)",
  every: "5m",
  endpoint: exportLegacyConsents,
});

export const _athleteHandover = new CronJob("people-athlete-handover", {
  title: "Tell athletes and guardians 30 days before 18, and hand the account over on the day",
  every: "1h",
  endpoint: runAthleteHandover,
});

/** The relay's schedule: every minute, so a put-back waits at most a minute after its decision. */
export const _registrationKitRelay = new CronJob("people-registration-kit-relay", {
  title: "Put back kit of declined or withdrawn registrations; retry, then alert on a dead letter",
  every: "1m",
  endpoint: relayRegistrationKitReversals,
});
