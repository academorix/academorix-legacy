import { CronJob } from "encore.dev/cron";

import { sweepCustomDomains } from "./domains";
import { dunningSweep } from "./dunning";
import { erasureSweep } from "./erasure";
import { trialSweep } from "./plans";
import { staffTransferSweep } from "./staff-assignments";

/** Trial reminders (day 10, day 14) and the switch to read-only once a trial has ended. */
export const _trialSweep = new CronJob("tenancy-trial-sweep", {
  title: "Trial reminders on day 10 and 14; read-only after day 15",
  every: "1h",
  endpoint: trialSweep,
});

/** Row 2.71 (D-10): unpaid academies turn read-only for staff at 14 days, suspended at 30. */
export const _dunningSweep = new CronJob("tenancy-dunning-sweep", {
  title: "Apply automatic read-only / suspended stages to unpaid academies",
  every: "1h",
  endpoint: dunningSweep,
});

/** Starts erasure for academies whose 30-day closing grace period has ended. */
export const _erasureSweep = new CronJob("tenancy-erasure-sweep", {
  title: "Publish erasure `due` once a closing academy's grace period ends",
  every: "1h",
  endpoint: erasureSweep,
});

/** Custom domains not live yet: DNS + certificate re-check for their first 72 h (ADR 0014 §7). */
export const _customDomainSweep = new CronJob("tenancy-custom-domain-sweep", {
  title: "Re-check custom domains that aren't live yet",
  every: "10m",
  endpoint: sweepCustomDomains,
});

/** Approved staff transfers whose effective date has come (row 2.13). */
export const _staffTransferSweep = new CronJob("tenancy-staff-transfer-sweep", {
  title: "Complete approved staff transfers on their effective date",
  every: "1h",
  endpoint: staffTransferSweep,
});
