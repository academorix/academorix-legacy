import { api, type Header, type Query } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";

import { guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import {
  cancelAudit,
  cancelWorkflowRunIn,
  listWorkflowRuns,
  workflowRunDetail,
  workflowScope,
  type WorkflowRunDetailWire,
  type WorkflowRunsWire,
} from "#lib/workflow-runs";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";

import { workflowTick } from "../../../infra/topics";
import { workflows } from "../services/workflows.service";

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
