// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { relayAttendanceOutbox } from "../modules/attendance/actions/outbox.action";

export const _relay = new CronJob("attendance-outbox-relay", {
  title: "Relay attendance outcomes (recorded / corrected) left in the outbox",
  every: "1m",
  endpoint: relayAttendanceOutbox,
});
