// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { runCoachRemindersNow } from "../modules/scheduling/actions/coach-reminders.action";
import { runSmartRemindersNow } from "../modules/scheduling/actions/smart-reminder.action";
import { sweepSessionWaitlists } from "../modules/scheduling/actions/waitlist.action";

export const _coachReminders = new CronJob("scheduling-coach-reminders", {
  title: "Coach session reminders and RSVP summaries, at each coach's own lead",
  every: "15m",
  endpoint: runCoachRemindersNow,
});

export const _smartRsvpReminders = new CronJob("scheduling-smart-rsvp-reminders", {
  title: "Smart RSVP reminder: regular attendees who haven't answered, once per session",
  every: "15m",
  endpoint: runSmartRemindersNow,
});

export const _waitlistSweep = new CronJob("scheduling-waitlist-offers", {
  title: "Lapse expired waitlist offers and offer freed places",
  every: "5m",
  endpoint: sweepSessionWaitlists,
});
