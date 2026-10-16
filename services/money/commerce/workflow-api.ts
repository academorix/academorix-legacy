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
import { auditRecorded } from "../../platform/audit/events";
import { auditMessage, type AuditInput } from "../../lib/audit";
import type { AuthData } from "../../lib/auth-data";
import { idempotencyStore } from "./cache";
import { engine } from "./workflows";

/*
 * Background processes of commerce (@academorix/workflows): the console's runs view
 * (Settings → Background processes) and the engine's one-minute tick — due retries, lost
 * workers, the outbox, retention.
 */

/** A person's retry / cancel of a run (not a money movement, so not through writeOp). */
const recordAudit = (a: AuthData, tenantId: string, input: AuditInput) =>
  auditRecorded.publish(auditMessage(a, tenantId, input)).then(() => undefined);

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
  { expose: true, auth: true, method: "GET", path: "/commerce/workflows/runs" },
  async (req: RunsRequest): Promise<WorkflowRunPageWire> => listWorkflowRuns(engine, req),
);

export const workflowRun = api(
  { expose: true, auth: true, method: "GET", path: "/commerce/workflows/runs/:id" },
  async ({ id }: { id: string }): Promise<WorkflowRunDetailWire> => getWorkflowRun(engine, id),
);

export const retryWorkflow = api(
  { expose: true, auth: true, method: "POST", path: "/commerce/workflows/runs/:id/retry" },
  async (req: RunActionRequest): Promise<WorkflowRunActionWire> =>
    retryWorkflowRun(engine, idempotencyStore, recordAudit, req.id, req.idempotencyKey),
);

export const cancelWorkflow = api(
  { expose: true, auth: true, method: "POST", path: "/commerce/workflows/runs/:id/cancel" },
  async (req: RunActionRequest): Promise<WorkflowRunActionWire> =>
    cancelWorkflowRun(engine, idempotencyStore, recordAudit, req.id, req.idempotencyKey),
);

/** Internal: the workflow engine's tick (the cron's body). */
export const tickWorkflows = api(
  { expose: false, method: "POST", path: "/internal/commerce/workflows/tick" },
  async (): Promise<{
    tenants: number;
    steps: number;
    recovered: number;
    published: number;
    purged: number;
  }> => engine.tick(),
);

export const _workflows = new CronJob("commerce-workflows", {
  title: "Run due workflow steps: retries, lost workers, outbox, retention",
  every: "1m",
  endpoint: tickWorkflows,
});
