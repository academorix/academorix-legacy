/*
 * Workflow runs (BL 14.15, services/platform/service-kit/workflow-runs.ts): the durable processes each service
 * runs on @academorix/workflows — WhatsApp → SMS → email fallback (notifications), scope-node
 * provisioning (tenancy). The console's Settings → Background processes lists the stuck ones
 * (failed, or not moved for 15 minutes), shows a run's steps and cancels an open run.
 *
 * Each adopting service serves its own runs, so every call names the service. The academy comes
 * from the session (`workflows.view`, `workflows.manage` to cancel); `system: true` reads runs
 * without an academy and is answered for platform operators only (not_found otherwise). A run's
 * data never comes back: names, states, attempts and error codes only.
 */

import type { Idempotent } from "../idempotency";

/** The services that run workflows today, in the order the console lists them. */
export const WORKFLOW_SERVICES = ["notifications", "tenancy"] as const;
export type WorkflowService = (typeof WORKFLOW_SERVICES)[number];

export type WorkflowRunState =
  | "running"
  | "waiting"
  | "compensating"
  | "done"
  | "failed"
  | "reverted"
  | "cancelled";

export type WorkflowStepState = "due" | "waiting" | "done" | "skipped" | "failed" | "compensated";

/** `stuck`: failed, or running / compensating and not moved for 15 minutes. */
export type WorkflowRunsView = "stuck" | "recent";

export interface WorkflowRun {
  id: string;
  service: string;
  /** The workflow's name (`message-fallback`, `provision-scope-node` …). */
  workflow: string;
  state: string;
  /** A run without an academy (operators only). */
  system: boolean;
  /** `usr_…` or `system`. */
  actor: string;
  error: string | null;
  stuck: boolean;
  parentRunId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowStep {
  step: string;
  state: string;
  attempt: number;
  error: string | null;
  updatedAt: string;
}

export interface WorkflowRunDetail {
  run: WorkflowRun;
  steps: WorkflowStep[];
}

export interface WorkflowRunsQuery {
  view?: WorkflowRunsView;
  system?: boolean;
}

export interface WorkflowsApi {
  /** `GET /notifications/workflow-runs` — `workflows.view`. */
  notificationsWorkflowRuns(input: WorkflowRunsQuery): Promise<{ items: WorkflowRun[] }>;
  /** `GET /notifications/workflow-runs/:id` — a run and its step timeline. */
  notificationsWorkflowRun(input: { id: string; system?: boolean }): Promise<WorkflowRunDetail>;
  /** `POST /notifications/workflow-runs/:id/cancel` — `workflows.manage`; compensates first. */
  cancelNotificationsWorkflowRun(
    input: Idempotent & { id: string; system?: boolean },
  ): Promise<WorkflowRunDetail>;
  /** `GET /tenancy/workflow-runs` — `workflows.view`. */
  tenancyWorkflowRuns(input: WorkflowRunsQuery): Promise<{ items: WorkflowRun[] }>;
  /** `GET /tenancy/workflow-runs/:id` — a run and its step timeline. */
  tenancyWorkflowRun(input: { id: string; system?: boolean }): Promise<WorkflowRunDetail>;
  /** `POST /tenancy/workflow-runs/:id/cancel` — `workflows.manage`; compensates first. */
  cancelTenancyWorkflowRun(
    input: Idempotent & { id: string; system?: boolean },
  ): Promise<WorkflowRunDetail>;
}

/** Open states: a run in one of these can still be cancelled. */
export const OPEN_WORKFLOW_STATES: readonly string[] = ["running", "waiting", "compensating"];
