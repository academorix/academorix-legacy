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
import { engine } from "./workflows";

/*
 * Background processes of notifications (@academorix/workflows): the console's runs view
 * (Settings → Background processes) and the engine's one-minute tick — due retries, the 10-minute
 * receipt waits, lost workers, the outbox, retention.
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
  { expose: true, auth: true, method: "GET", path: "/notifications/workflows/runs" },
  async (req: RunsRequest): Promise<WorkflowRunPageWire> => listWorkflowRuns(engine, req),
);

export const workflowRun = api(
  { expose: true, auth: true, method: "GET", path: "/notifications/workflows/runs/:id" },
  async ({ id }: { id: string }): Promise<WorkflowRunDetailWire> => getWorkflowRun(engine, id),
);

export const retryWorkflow = api(
  { expose: true, auth: true, method: "POST", path: "/notifications/workflows/runs/:id/retry" },
  async (req: RunActionRequest): Promise<WorkflowRunActionWire> =>
    retryWorkflowRun(engine, idempotencyStore, recordAudit, req.id, req.idempotencyKey),
);

export const cancelWorkflow = api(
  { expose: true, auth: true, method: "POST", path: "/notifications/workflows/runs/:id/cancel" },
  async (req: RunActionRequest): Promise<WorkflowRunActionWire> =>
    cancelWorkflowRun(engine, idempotencyStore, recordAudit, req.id, req.idempotencyKey),
);

/** Internal: the workflow engine's tick (the cron's body). */
export const tickWorkflows = api(
  { expose: false, method: "POST", path: "/internal/notifications/workflows/tick" },
  async (): Promise<{
    tenants: number;
    steps: number;
    recovered: number;
    published: number;
    purged: number;
  }> => engine.tick(),
);

export const _workflows = new CronJob("notifications-workflows", {
  title: "Run due workflow steps: retries, receipt waits, lost workers, outbox, retention",
  every: "1m",
  endpoint: tickWorkflows,
});
