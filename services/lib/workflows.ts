import {
  RUN_STATES,
  WorkflowNotFoundError,
  WorkflowStateError,
  type RunState,
  type WorkflowEngine,
  type WorkflowLifecycleEvent,
  type WorkflowRunDetail,
  type WorkflowRunSummary,
} from "@academorix/workflows";
import { APIError } from "encore.dev/api";
import log from "encore.dev/log";
import type { StructKeyspace } from "encore.dev/storage/cache";

import type { AuditInput } from "./audit";
import type { AuthData } from "./auth-data";
import { can, requirePermission, tenantCaller } from "./authz";
import { guard } from "./errors";
import { idempotent, type IdempotencyKey, type IdempotencyRecord } from "./idempotency";

/*
 * The service half of durable workflows (`@academorix/workflows`, backlog 14.15). A hosting
 * service declares — literally, for Encore's parser — its engine (workflows.ts), a one-minute
 * `CronJob` calling `engine.tick()`, and four console endpoints:
 *
 *   GET  /<service>/workflows/runs              workflows.view
 *   GET  /<service>/workflows/runs/:id          workflows.view
 *   POST /<service>/workflows/runs/:id/retry    workflows.manage, audited
 *   POST /<service>/workflows/runs/:id/cancel   workflows.manage, audited
 *
 * whose bodies are the helpers below. Tenant comes from AuthData only; a run of another tenant
 * is `not_found` (RLS + the explicit tenant predicate). The wire carries ids, step names, states,
 * counts, times and the workflow's redacted facts — never a step's input or output.
 */

export interface WorkflowRunsRequest {
  state?: string;
  workflow?: string;
  attention?: boolean;
  cursor?: string;
  limit?: number;
}

export interface WorkflowRunWire {
  id: string;
  /** The Encore service that runs it (`notifications`, `tenancy`, `commerce`). */
  service: string;
  workflow: string;
  title: string;
  state: string;
  key: string;
  startedBy: string;
  currentStep: string | null;
  error: string | null;
  attention: boolean;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

export interface WorkflowStepWire {
  index: number;
  name: string;
  kind: string;
  state: string;
  attempts: number;
  compensationAttempts: number;
  error: string | null;
  dueAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface WorkflowFactWire {
  key: string;
  value: string;
}

export interface WorkflowRunDetailWire {
  run: WorkflowRunWire;
  steps: WorkflowStepWire[];
  upcoming: string[];
  facts: WorkflowFactWire[];
  canRetry: boolean;
  canCancel: boolean;
}

export interface WorkflowNameWire {
  name: string;
  title: string;
}

export interface WorkflowRunPageWire {
  items: WorkflowRunWire[];
  nextCursor: string | null;
  workflows: WorkflowNameWire[];
}

export interface WorkflowRunActionWire {
  run: WorkflowRunWire;
}

type Store = StructKeyspace<IdempotencyKey, IdempotencyRecord>;
type Audit = (a: AuthData, tenantId: string, input: AuditInput) => Promise<void>;

const runWire = (service: string, r: WorkflowRunSummary): WorkflowRunWire => ({
  id: r.id,
  service,
  workflow: r.workflow,
  title: r.title,
  state: r.state,
  key: r.key,
  startedBy: r.startedBy,
  currentStep: r.currentStep,
  error: r.error,
  attention: r.attention,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
  finishedAt: r.finishedAt,
});

function detailWire(service: string, d: WorkflowRunDetail, manage: boolean): WorkflowRunDetailWire {
  return {
    run: runWire(service, d),
    steps: d.steps.map((s) => ({ ...s })),
    upcoming: [...d.upcoming],
    facts: Object.entries(d.facts).map(([key, value]) => ({
      key,
      value: value === null ? "" : String(value),
    })),
    canRetry: manage && d.canRetry,
    canCancel: manage && d.canCancel,
  };
}

function mapError(e: unknown): unknown {
  if (e instanceof WorkflowNotFoundError) return APIError.notFound("background process not found");
  if (e instanceof WorkflowStateError) return APIError.failedPrecondition(e.message);
  return e;
}

async function run<T>(fn: () => Promise<T>): Promise<T> {
  return guard(async () => {
    try {
      return await fn();
    } catch (e) {
      throw mapError(e);
    }
  });
}

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "";

export function listWorkflowRuns(
  engine: WorkflowEngine,
  req: WorkflowRunsRequest,
): Promise<WorkflowRunPageWire> {
  return run(async () => {
    const a = tenantCaller();
    requirePermission(a, "workflows.view", null);
    if (req.state && !RUN_STATES.includes(req.state as RunState))
      throw APIError.invalidArgument(`state must be one of ${RUN_STATES.join(", ")}`);
    if (req.workflow && !engine.workflows().some((w) => w.name === req.workflow))
      throw APIError.invalidArgument("unknown workflow");
    const page = await engine.listRuns(a.tenantID, {
      state: req.state as RunState | undefined,
      workflow: req.workflow,
      attention: req.attention,
      cursor: req.cursor,
      limit: req.limit,
    });
    return {
      items: page.items.map((r) => runWire(engine.service, r)),
      nextCursor: page.nextCursor,
      workflows: engine.workflows(),
    };
  });
}

export function getWorkflowRun(engine: WorkflowEngine, id: string): Promise<WorkflowRunDetailWire> {
  return run(async () => {
    const a = tenantCaller();
    requirePermission(a, "workflows.view", null);
    const d = await engine.getRun(a.tenantID, id);
    return detailWire(engine.service, d, can(a, "workflows.manage", null));
  });
}

export function retryWorkflowRun(
  engine: WorkflowEngine,
  store: Store,
  audit: Audit,
  id: string,
  idempotencyKey: string | undefined,
): Promise<WorkflowRunActionWire> {
  return run(async () => {
    const a = tenantCaller();
    requirePermission(a, "workflows.manage", null);
    return idempotent(
      store,
      { tenant: a.tenantID, op: "retryWorkflowRun", key: idempotencyKey },
      async () => {
        const before = await engine.getRun(a.tenantID, id);
        await engine.retry(a.tenantID, id);
        const after = await engine.getRun(a.tenantID, id);
        await audit(a, a.tenantID, {
          action: "workflow_run.retried",
          scopePath: rootOf(a),
          target: { type: "workflow_run", id, label: before.title },
          changes: [
            { field: "state", before: before.state, after: after.state, class: "public" },
            { field: "step", after: before.currentStep ?? "", class: "public" },
          ],
          idempotencyKey,
        });
        return { run: runWire(engine.service, after) };
      },
    );
  });
}

export function cancelWorkflowRun(
  engine: WorkflowEngine,
  store: Store,
  audit: Audit,
  id: string,
  idempotencyKey: string | undefined,
): Promise<WorkflowRunActionWire> {
  return run(async () => {
    const a = tenantCaller();
    requirePermission(a, "workflows.manage", null);
    return idempotent(
      store,
      { tenant: a.tenantID, op: "cancelWorkflowRun", key: idempotencyKey },
      async () => {
        const before = await engine.getRun(a.tenantID, id);
        await engine.cancel(a.tenantID, id, a.actingFor?.operatorName ?? a.displayName);
        const after = await engine.getRun(a.tenantID, id);
        await audit(a, a.tenantID, {
          action: "workflow_run.cancelled",
          scopePath: rootOf(a),
          target: { type: "workflow_run", id, label: before.title },
          changes: [{ field: "state", before: before.state, after: after.state, class: "public" }],
          idempotencyKey,
        });
        return { run: runWire(engine.service, after) };
      },
    );
  });
}

/** Lifecycle events and tick failures → structured logs (ids and names only). */
export function workflowLogging(service: string) {
  const logger = log.with({ service, component: "workflows" });
  return {
    onEvent(e: WorkflowLifecycleEvent) {
      const fields = {
        type: e.type,
        tenant: e.tenantId,
        workflow: e.workflow,
        run: e.runId,
        ...(e.step ? { step: e.step } : {}),
        ...(e.attempt !== undefined ? { attempt: e.attempt } : {}),
        ...(e.error ? { error: e.error } : {}),
      };
      if (e.type === "run.failed" || e.type === "step.compensation_failed")
        logger.error("workflow needs a person", fields);
      else if (
        e.type === "step.failed" ||
        e.type === "step.retrying" ||
        e.type === "step.recovered"
      )
        logger.warn("workflow step did not succeed", fields);
      else logger.info("workflow progressed", fields);
    },
    onError(what: string, tenantId: string, error: unknown) {
      logger.error("workflow engine error", {
        what,
        tenant: tenantId,
        error: error instanceof Error ? error.message : "unknown",
      });
    },
  };
}
