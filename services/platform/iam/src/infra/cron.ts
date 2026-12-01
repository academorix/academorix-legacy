// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { dslNominationSweep } from "../modules/grants/actions/dsl-nomination-sweep";
import { relayGrantOutbox } from "../modules/grants/actions/grant-outbox";
import { inviteReminderSweep } from "../modules/staff_invites/actions/invite-reminders.action";
import { sweepIamJobInputs } from "../modules/staff_invites/actions/job-inputs.action";

export const _inviteReminderSweep = new CronJob("iam-invite-reminder-sweep", {
  title: "Remind inviters and invitees once before a staff invite expires",
  every: "1h",
  endpoint: inviteReminderSweep,
});

export const _jobInputsSweep = new CronJob("iam-job-inputs-sweep", {
  title: "Delete queued-job input (may hold personal data) a day after its last use",
  every: "1h",
  endpoint: sweepIamJobInputs,
});

export const _dslNominationSweep = new CronJob("iam-dsl-nomination-expiry-sweep", {
  title: "Close safeguarding lead requests that ran out after 7 days and tell the person who asked",
  every: "1h",
  endpoint: dslNominationSweep,
});

/** Every minute: the grant changes a crash or a failed publish left in the outbox. */
export const _grantOutboxRelay = new CronJob("iam-grant-outbox-relay", {
  title: "Relay iam's grant-changed events left in the outbox",
  every: "1m",
  endpoint: relayGrantOutbox,
});
