// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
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
