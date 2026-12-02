// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { dslRotaCheckCron } from "../modules/dsl_rota/actions/dsl-rota-check";
import { checkDslRotaDelivery } from "../modules/dsl_rota/actions/dsl-rota-delivery";
import { emergencyHeartbeat } from "../modules/emergency/actions/emergency-heartbeat.action";
import { runEmergencySweep } from "../modules/emergency/actions/emergency-sweeper.action";
import { credentialExpiryDaily } from "../modules/read_model/actions/internal.action";
import { noLeadReminderCron } from "../modules/safeguarding/actions/no-lead.action";
import { retentionSweep } from "../modules/safeguarding/actions/retention.action";
import { latePickupsNow } from "../modules/session_safety/actions/late-pickup.action";

export const _emergencyHeartbeat = new CronJob("safety-emergency-betterstack-heartbeat", {
  title:
    "Better Stack heartbeat: ping when emergency alerts can fan out (nothing stuck over 2 minutes)",
  every: "5m",
  endpoint: emergencyHeartbeat,
});

export const _emergencySweep = new CronJob("safety-emergency-sweep", {
  title:
    "Emergency alerts: stage the hand-off again for sends that were interrupted, page on-call when one gives up",
  every: "1m",
  endpoint: runEmergencySweep,
});

export const _credentialExpiry = new CronJob("safety-credential-expiry", {
  title: "Staff credentials: expiry reminders (30 / 14 / 7 / 0 days) and assignment blocking",
  schedule: "0 4 * * *",
  endpoint: credentialExpiryDaily,
});

// Hourly since ACA-3101 s6: the 07:00 UTC run is the daily one for every academy; other hours retry
// only the academies whose run failed (noLeadRetries).
export const _noLeadReminder = new CronJob("safety-no-lead-reminder", {
  title:
    "Safeguarding: tell owners and admins a case has no safeguarding lead (no detail, daily at 07:00 UTC; hourly retry after a failed run)",
  schedule: "0 * * * *",
  endpoint: noLeadReminderCron,
});

export const _retentionSweep = new CronJob("safety-retention-sweep", {
  title: "Purge sealed safeguarding cases once the child is 25 and retention.safeguarding ends",
  every: "24h",
  endpoint: retentionSweep,
});

export const _latePickups = new CronJob("safety-late-pickups", {
  title: "Late pickup: children still waiting after their session ended (count only)",
  every: "5m",
  endpoint: latePickupsNow,
});

// The name is a literal (Encore reads it statically); it equals DSL_ROTA_CHECK, the alert's target id.
export const _dslRotaCheck = new CronJob("safety-dsl-rota-check", {
  title:
    "Safeguarding lead rota: repair it from iam's dsl grants and alert Ops on any drift (counts only)",
  every: "15m",
  endpoint: dslRotaCheckCron,
});

export const _dslRotaDeliveryCheck = new CronJob("safety-dsl-rota-delivery-check", {
  title: "DSL rota delivery: log when grant changes wait over 10 min or dead-letter (counts only)",
  every: "1m",
  endpoint: checkDslRotaDelivery,
});
