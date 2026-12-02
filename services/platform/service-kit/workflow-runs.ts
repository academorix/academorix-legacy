import type { Engine, RunRow, RunScope, StepRow } from "@academorix/workflows";
import { info } from "encore.dev/log";

import type { AuditInput } from "./audit";
import type { AuthData } from "./auth-data";
import { caller, requirePermission } from "./authz";
import { coded } from "./errors";
import { operatorFactorSatisfied } from "./support-access";

/*
 * The workflow runs view (BL 14.15, cbc6fc6270:docs/plans/workflows.md "Observability"): every service
 * that adopts @academorix/workflows declares three literal endpoints over its own engine —
 *
 *   GET  /<service>/workflow-runs                 stuck (default) or recent runs
 *   GET  /<service>/workflow-runs/:id             one run and its step timeline
 *   POST /<service>/workflow-runs/:id/cancel      cancel an open run (it compensates first)
 *
 * — and calls these helpers. The scope comes from AuthData only: the caller's active academy
 * with `workflows.view` (`workflows.manage` to cancel), or `system` runs for a platform operator
 * (Operator Flag + a second factor on this sign-in, never inside an impersonation session).
 * Anyone else asking for system runs gets `not_found`, as if the routes did not exist. The three
 * endpoints carry `tags: ["operator-system"]` (OPERATOR_SYSTEM_TAG) so the Impersonation
 * Middleware lets an operator through; `workflowScope` then refuses an operator any academy.
 *
 * The wire carries ids, names, states, step names, attempts and error codes — never a run's
 * input, result or compensate input (they may hold whatever a service's steps pass).
 */

/** A run not moved for this long (running / compensating) is stuck; `failed` always is. */
export const STUCK_AFTER_MS = 15 * 60_000;

export interface WorkflowRunWire {
  id: string;
  /** The adopting service (notifications, tenancy, …). */
  service: string;
  workflow: string;
  /** running | waiting | compensating | done | failed | reverted | cancelled */
  state: string;
  /** True for a run without an academy (operators only). */
  system: boolean;
  /** `usr_…` or `system`. */
  actor: string;
  error: string | null;
  /** True when it needs a person: failed, or running / compensating and not moved for 15 min. */
  stuck: boolean;
  /** The run that started this one (a sub-workflow or a fan-out child), if any. */
  parentRunId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowStepWire {
  step: string;
  /** due | waiting | done | skipped | failed | compensated */
  state: string;
  attempt: number;
  error: string | null;
  updatedAt: string;
}

export interface WorkflowRunDetailWire {
  run: WorkflowRunWire;
  steps: WorkflowStepWire[];
}

export interface WorkflowRunsWire {
  items: WorkflowRunWire[];
}

const OPEN: ReadonlySet<string> = new Set(["running", "waiting", "compensating"]);

export function isStuck(r: Pick<RunRow, "state" | "updatedAt">, now = new Date()): boolean {
  if (r.state === "failed") return true;
  if (r.state !== "running" && r.state !== "compensating") return false;
  return now.getTime() - r.updatedAt.getTime() >= STUCK_AFTER_MS;
}

export function runWire(service: string, r: RunRow, now = new Date()): WorkflowRunWire {
  return {
    id: r.id,
    service,
    workflow: r.workflow,
    state: r.state,
    system: r.tenantId === null,
    actor: r.actor,
    error: r.error,
    stuck: isStuck(r, now),
    parentRunId: r.parentRunId,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export function stepWire(s: StepRow): WorkflowStepWire {
  return {
    step: s.step,
    state: s.state,
    attempt: s.attempt,
    error: s.error,
    updatedAt: s.updatedAt.toISOString(),
  };
}

/** The run scope a caller may read (or, with `workflows.manage`, cancel) in. */
export function workflowScope(
  system: boolean | undefined,
  permission: "workflows.view" | "workflows.manage",
): { scope: RunScope; a: AuthData } {
  const a = caller();
  if (system) {
    if (!operatorFactorSatisfied(a))
      throw coded.notFound("operator_factor_not_satisfied", "not found");
    return { scope: "system", a };
  }
  // The routes carry OPERATOR_SYSTEM_TAG so an operator reaches the system view; operator power
  // still never confers academy access (spec 046, criterion 3.5).
  if (a.operator === true && !a.actingFor)
    throw coded.notFound("operator_not_in_session", "not found");
  if (!a.tenantID)
    throw coded.failedPrecondition("no_active_tenant", "no active tenant; switch tenant first");
  requirePermission(a, permission, null);
  return { scope: { tenantID: a.tenantID }, a };
}

/** The stuck view (default) or the most recent runs, newest change last for stuck ones. */
export async function listWorkflowRuns(
  service: string,
  engine: Engine,
  scope: RunScope,
  view: "stuck" | "recent",
  now = new Date(),
): Promise<WorkflowRunsWire> {
  if (view === "recent") {
    const rows = await engine.listRuns(scope, { limit: 100 });
    return { items: rows.map((r) => runWire(service, r, now)) };
  }
  const [stale, failed] = await Promise.all([
    engine.listRuns(scope, {
      states: ["running", "compensating"],
      updatedBefore: new Date(now.getTime() - STUCK_AFTER_MS),
      limit: 100,
    }),
    engine.listRuns(scope, { states: ["failed"], limit: 100 }),
  ]);
  const items = [...stale, ...failed]
    .sort((x, y) => x.updatedAt.getTime() - y.updatedAt.getTime())
    .slice(0, 100)
    .map((r) => runWire(service, r, now));
  return { items };
}

export async function workflowRunDetail(
  service: string,
  engine: Engine,
  scope: RunScope,
  runId: string,
): Promise<WorkflowRunDetailWire> {
  const found = await engine.getRun(scope, runId);
  if (!found) throw coded.notFound("workflow_run_not_found", "workflow run not found");
  return { run: runWire(service, found.run), steps: found.steps.map(stepWire) };
}

/** The audit entry of an academy member's cancel: ids, the workflow name and the state only. */
export function cancelAudit(
  a: AuthData,
  runId: string,
  out: WorkflowRunDetailWire,
  idempotencyKey: string,
): AuditInput {
  return {
    action: "workflow_run.cancelled",
    scopePath: a.grantedPaths[0]?.split(".")[0] ?? "unknown",
    target: { type: "workflow_run", id: runId, label: `${out.run.service} · ${out.run.workflow}` },
    changes: [{ field: "state", after: out.run.state, class: "internal" }],
    idempotencyKey,
  };
}

/**
 * Cancels an open run (its finished steps compensate first, then `cancelled`). Not visible in
 * the scope ⇒ not_found; already finished ⇒ failed_precondition. Returns the run afterwards.
 */
export async function cancelWorkflowRunIn(
  service: string,
  engine: Engine,
  scope: RunScope,
  runId: string,
  a: AuthData,
): Promise<WorkflowRunDetailWire> {
  const found = await engine.getRun(scope, runId);
  if (!found) throw coded.notFound("workflow_run_not_found", "workflow run not found");
  if (!OPEN.has(found.run.state)) {
    // A replayed cancel of a run it already cancelled answers the run as it is.
    if (found.run.state === "cancelled") return workflowRunDetail(service, engine, scope, runId);
    throw coded.failedPrecondition(
      "workflow_run_already_finished",
      "this run has already finished",
    );
  }
  await engine.cancel(runId, scope);
  if (scope === "system")
    info("system workflow run cancelled by an operator", {
      service,
      runId,
      workflow: found.run.workflow,
      operator: a.userID,
    });
  return workflowRunDetail(service, engine, scope, runId);
}
