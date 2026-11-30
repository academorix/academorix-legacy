// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { sweepOwedFacts } from "../modules/athletes/actions/facts-sweep.action";
import { sweepPeopleJobInputs } from "../modules/athletes/actions/job-inputs.action";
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
