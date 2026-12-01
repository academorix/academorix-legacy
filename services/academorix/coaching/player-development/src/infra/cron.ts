// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { goalsDaily, relayOutbox } from "../modules/development/actions/api-goals.action";

/** Goals: achieve met goals, miss unmet ones past their due date, and warn 7 days ahead. */
export const _goalsDaily = new CronJob("development-goals-daily", {
  title: "Goals: auto-achieve, mark missed, due-soon notices",
  schedule: "30 3 * * *",
  endpoint: goalsDaily,
});

/** Publishes goal / audit events a crash left in the outbox (BL 14.18). */
export const _outboxRelay = new CronJob("development-outbox-relay", {
  title: "Relay development's goal and audit events left in the outbox",
  every: "1m",
  endpoint: relayOutbox,
});
