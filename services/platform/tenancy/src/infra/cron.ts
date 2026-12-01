// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { recoverDemoSeed } from "../database/seeders/demo-ops.seeder";
import { domainHealthSweep } from "../modules/domain/actions/domain-health.action";
import { erasureCertificateSweep } from "../modules/erasure_certificate/actions/erasure-certificate.action";
import { erasureTombstoneSweep } from "../modules/erasure/actions/erasure-tombstones.action";
import { erasureSweep } from "../modules/erasure/actions/erasure.action";
import { foundingNoticeSweep } from "../modules/founding/actions/founding-notice.action";
import { backfillOrganizationOwners } from "../modules/org/actions/org-jobs.action";
import { staffTransferSweep } from "../modules/staff/actions/staff-assignments.action";
import {
  staffPhotoLeaverCheck,
  staffPhotoPurgeSweep,
} from "../modules/staff/actions/staff-photos.action";
import { sweepCustomDomains } from "../modules/tenancy/actions/domains.action";
import { dunningSweep } from "../modules/tenancy/actions/dunning.action";
import { sweepTenancyJobInputs } from "../modules/tenancy/actions/job-inputs.action";
import { runWorkflows } from "../modules/tenancy/actions/jobs.action";
import { trialSweep } from "../modules/tenancy/actions/plans.action";
import { sweepRealmHosts } from "../modules/tenancy/actions/realms.action";
import { adoptRequirementItems } from "../modules/tenancy/actions/requirements-adopt";
import { refreshStaleRollups } from "../modules/tenancy/actions/rollups.action";
import { moveLegacyTypeOptIns } from "../modules/tenancy/actions/type-modules.action";

export const _orgOwnerBackfill = new CronJob("tenancy-org-owner-backfill", {
  title: "Organisations with no member: the user owning every academy becomes owner",
  every: "6h",
  endpoint: backfillOrganizationOwners,
});

export const _orgRollups = new CronJob("tenancy-org-rollups", {
  title: "Organisation home: refresh dirty and hour-old academy roll-ups",
  every: "10m",
  endpoint: refreshStaleRollups,
});

export const _jobInputsSweep = new CronJob("tenancy-job-inputs-sweep", {
  title: "Delete queued-job input (may hold personal data) a day after its last use",
  every: "1h",
  endpoint: sweepTenancyJobInputs,
});

/** Trial reminders (day 10, day 14) and the switch to read-only once a trial has ended. */
export const _trialSweep = new CronJob("tenancy-trial-sweep", {
  title: "Trial reminders on day 10 and 14; read-only after day 15",
  every: "1h",
  endpoint: trialSweep,
});

/** ACA-2135: founding academies hear of the first charge after their free months, once, in time. */
export const _foundingNoticeSweep = new CronJob("tenancy-founding-notice-sweep", {
  title: "Founding academies: notice of the first charge before the free months end",
  every: "1h",
  endpoint: foundingNoticeSweep,
});

/** A demo-world seed step whose message died with its instance is republished (demo-ops.ts). */
export const _demoSeedRecover = new CronJob("tenancy-demo-seed-recover", {
  title: "Republish a lost demo-world seed step (up to 4 times) before the run reads interrupted",
  every: "5m",
  endpoint: recoverDemoSeed,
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

/** T09: an academy a restored backup brought back is erased again; old tombstones are removed. */
export const _erasureTombstoneSweep = new CronJob("tenancy-erasure-tombstone-sweep", {
  title: "Replay erasure for academies a restored backup brought back; drop expired tombstones",
  every: "24h",
  endpoint: erasureTombstoneSweep,
});

/** Certificates of erasure (ACA-854): issue a missed one; delete each after retention.audit.years. */
export const _erasureCertificateSweep = new CronJob("tenancy-erasure-certificate-sweep", {
  title: "Issue missed certificates of erasure and delete those past their audit retention",
  every: "24h",
  endpoint: erasureCertificateSweep,
});

/** Custom domains not live yet: DNS + certificate re-check every 5 min for 14 days (ADR 0014 §7). */
export const _customDomainSweep = new CronJob("tenancy-custom-domain-sweep", {
  title: "Re-check custom domains that aren't live yet",
  every: "5m",
  endpoint: sweepCustomDomains,
});

/** A live custom domain's daily health: DNS and certificate (domain-health.ts), 06:00 in Dubai. */
export const _customDomainHealth = new CronJob("tenancy-custom-domain-health", {
  title: "Check that live custom domains still have their records and certificate",
  schedule: "0 2 * * *",
  endpoint: domainHealthSweep,
});

/** Approved staff transfers whose effective date has come (row 2.13). */
export const _staffTransferSweep = new CronJob("tenancy-staff-transfer-sweep", {
  title: "Complete approved staff transfers on their effective date",
  every: "1h",
  endpoint: staffTransferSweep,
});

/** Official photos of people with no staff role for 30 days are deleted (staff-photos.ts). */
export const _staffPhotoPurge = new CronJob("tenancy-staff-photo-purge", {
  title: "Delete official photos of people who left 30 days ago",
  every: "6h",
  endpoint: staffPhotoPurgeSweep,
});

export const _workflows = new CronJob("tenancy-workflows", {
  title: "Run due workflow steps: scope-node provisioning, retries, crashed-worker leases",
  every: "1m",
  endpoint: runWorkflows,
});

export const _realmHostSweep = new CronJob("tenancy-realm-host-sweep", {
  title: "Re-check organization and authority sign-in hosts",
  every: "24h",
  endpoint: sweepRealmHosts,
});

export const _typeModulesMove = new CronJob("tenancy-type-modules-move", {
  title: "Business type: move config's overrides of true into each academy's added modules, once",
  every: "10m",
  endpoint: moveLegacyTypeOptIns,
});

/**
 * ACA-2935: a leaver's official photo comes down within 15 minutes even when the grant-changed
 * event was lost or the grant ended by its date (staff-photos.ts `checkStaffPhotoLeavers`): only
 * people whose grants changed since the last good run are read; a repair alerts Ops (counts only).
 */
export const _staffPhotoLeaverCheck = new CronJob("tenancy-staff-photo-leaver-check", {
  title: "Take down leavers' staff photos a lost event missed; alert Ops (counts only)",
  every: "15m",
  endpoint: staffPhotoLeaverCheck,
});

export const _requirementsAdopt = new CronJob("tenancy-requirements-adopt", {
  title: "Requirements: hand the old review items to the one register",
  schedule: "*/10 * * * *",
  endpoint: adoptRequirementItems,
});
