import { api, type Header, type Query } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";

import {
  cancelWorkflowRun,
  getWorkflowRun,
  listWorkflowRuns,
  retryWorkflowRun,
  type WorkflowRunActionWire,
  type WorkflowRunDetailWire,
  type WorkflowRunPageWire,
} from "../../lib/workflows";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { adoptStuckNodes, engine } from "./workflows";

/*
 * Background processes of tenancy (@academorix/workflows): the console's runs view
 * (Settings → Background processes) and the engine's one-minute tick — nodes left in
 * `provisioning` without a run are adopted, then due retries, lost workers, the outbox, retention.
 */

interface RunsRequest {
  state?: Query<"state">;
  workflow?: Query<"workflow">;
  attention?: Query<boolean, "attention">;
  cursor?: Query<"cursor">;
  limit?: Query<number, "limit">;
}

interface RunActionRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
}

export const workflowRuns = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/workflows/runs" },
  async (req: RunsRequest): Promise<WorkflowRunPageWire> => listWorkflowRuns(engine, req),
);

export const workflowRun = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/workflows/runs/:id" },
  async ({ id }: { id: string }): Promise<WorkflowRunDetailWire> => getWorkflowRun(engine, id),
);

export const retryWorkflow = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/workflows/runs/:id/retry" },
  async (req: RunActionRequest): Promise<WorkflowRunActionWire> =>
    retryWorkflowRun(engine, idempotencyStore, recordAudit, req.id, req.idempotencyKey),
);

export const cancelWorkflow = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/workflows/runs/:id/cancel" },
  async (req: RunActionRequest): Promise<WorkflowRunActionWire> =>
    cancelWorkflowRun(engine, idempotencyStore, recordAudit, req.id, req.idempotencyKey),
);

/** Internal: the workflow engine's tick (the cron's body). */
export const tickWorkflows = api(
  { expose: false, method: "POST", path: "/internal/tenancy/workflows/tick" },
  async (): Promise<{
    adopted: number;
    tenants: number;
    steps: number;
    recovered: number;
    published: number;
    purged: number;
  }> => {
    const adopted = await adoptStuckNodes();
    return { adopted, ...(await engine.tick()) };
  },
);

export const _workflows = new CronJob("tenancy-workflows", {
  title: "Set up scope nodes left in provisioning; run due workflow steps, outbox, retention",
  every: "1m",
  endpoint: tickWorkflows,
});
