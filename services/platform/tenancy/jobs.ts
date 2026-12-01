import { api, type Header, type Query } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { Subscription } from "encore.dev/pubsub";

import { guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import {
  cancelAudit,
  cancelWorkflowRunIn,
  listWorkflowRuns,
  workflowRunDetail,
  workflowScope,
  type WorkflowRunDetailWire,
  type WorkflowRunsWire,
} from "../../lib/workflow-runs";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { domainHealthSweep } from "./domain-health";
import { sweepCustomDomains } from "./domains";
import { recoverDemoSeed } from "./demo-ops";
import { dunningSweep } from "./dunning";
import { foundingNoticeSweep } from "./founding-notice";
import { erasureSweep } from "./erasure";
import { erasureTombstoneSweep } from "./erasure-tombstones";
import { erasureCertificateSweep } from "./erasure-certificate";
import { trialSweep } from "./plans";
import { staffTransferSweep } from "./staff-assignments";
import { staffPhotoLeaverCheck, staffPhotoPurgeSweep } from "./staff-photos";
import { workflowTick } from "./events";
import { workflows } from "./workflows";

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

/** Official photos of people with no staff role for 30 days are deleted (staff-photos.ts). */
export const _staffPhotoPurge = new CronJob("tenancy-staff-photo-purge", {
  title: "Delete official photos of people who left 30 days ago",
  every: "6h",
  endpoint: staffPhotoPurgeSweep,
});

/*
 * Durable workflows (BL 14.15, workflows.ts): the engine's two triggers and the runs view.
 *
 *   tenancy-workflow-tick   subscription — a poke when a request could not drive its own run
 *   tenancy-workflows       cron, every minute — provisioning left by a crash, retries, leases
 *   GET  /tenancy/workflow-runs              stuck (default) or recent runs
 *   GET  /tenancy/workflow-runs/:id          one run and its step timeline
 *   POST /tenancy/workflow-runs/:id/cancel   cancel an open run (workflows.manage)
 */

export const _workflowTick = new Subscription(workflowTick, "tenancy-workflow-tick", {
  handler: async () => {
    await (await workflows()).tickUntilIdle();
  },
  maxConcurrency: 2,
});

/** Internal: the workflow sweeper — runs every due step, timer, timeout and retry. */
export const runWorkflows = api(
  { expose: false, method: "POST", path: "/internal/tenancy/workflows/tick" },
  async (): Promise<{ handled: number }> => ({
    handled: await (await workflows()).tickUntilIdle(),
  }),
);

export const _workflows = new CronJob("tenancy-workflows", {
  title: "Run due workflow steps: scope-node provisioning, retries, crashed-worker leases",
  every: "1m",
  endpoint: runWorkflows,
});

const SERVICE = "tenancy";

interface WorkflowRunsRequest {
  /** `stuck` (default): failed, or running / compensating and not moved for 15 minutes. */
  view?: Query<"stuck" | "recent">;
  /** Platform operators only: runs without an academy. */
  system?: Query<boolean>;
}

export const workflowRuns = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/tenancy/workflow-runs",
    tags: ["operator-system"],
  },
  async (req: WorkflowRunsRequest): Promise<WorkflowRunsWire> =>
    guard(async () => {
      const { scope } = workflowScope(req.system, "workflows.view");
      return listWorkflowRuns(
        SERVICE,
        await workflows(),
        scope,
        req.view === "recent" ? "recent" : "stuck",
      );
    }),
);

interface WorkflowRunRequest {
  id: string;
  system?: Query<boolean>;
}

export const workflowRun = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/tenancy/workflow-runs/:id",
    tags: ["operator-system"],
  },
  async (req: WorkflowRunRequest): Promise<WorkflowRunDetailWire> =>
    guard(async () => {
      const { scope } = workflowScope(req.system, "workflows.view");
      return workflowRunDetail(SERVICE, await workflows(), scope, req.id);
    }),
);

interface CancelWorkflowRunRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  system?: Query<boolean>;
}

export const cancelWorkflowRun = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/workflow-runs/:id/cancel",
    tags: ["operator-system"],
  },
  async (req: CancelWorkflowRunRequest): Promise<WorkflowRunDetailWire> =>
    guard(async () => {
      const { scope, a } = workflowScope(req.system, "workflows.manage");
      const tenant = scope === "system" ? null : scope.tenantID;
      return idempotent(
        idempotencyStore,
        { tenant, actor: idempotencyActor(a), op: "cancelWorkflowRun", key: req.idempotencyKey },
        async () => {
          const out = await cancelWorkflowRunIn(SERVICE, await workflows(), scope, req.id, a);
          if (tenant) await recordAudit(a, tenant, cancelAudit(a, req.id, out, req.idempotencyKey));
          return out;
        },
      );
    }),
);
