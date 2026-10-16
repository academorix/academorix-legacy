/**
 * Background processes — durable workflow runs (`@academorix/workflows`, backlog 14.15). Each
 * hosting service keeps its own runs; the console's Settings → Background processes reads one
 * service at a time:
 *
 *   notifications   whatsapp-delivery      WhatsApp → wait 10 min for the receipt → SMS → email
 *   tenancy         provision-scope-node   announce → activate → announce a new scope node
 *   commerce        registration-billing   membership + first invoice → announce → await payment
 *
 * `workflows.view` lists and opens runs; `workflows.manage` retries and cancels them (the server
 * answers `canRetry` / `canCancel`). Runs carry ids, step names, states, counts and times only —
 * never a step's input or output; `facts` is the workflow's own redacted summary.
 */

export const WORKFLOW_SERVICES = ["notifications", "tenancy", "commerce"] as const;
export type WorkflowService = (typeof WORKFLOW_SERVICES)[number];

export type WorkflowRunState =
  | "running"
  | "waiting"
  | "compensating"
  | "done"
  | "failed"
  | "reverted"
  | "cancelled";

export const WORKFLOW_RUN_STATES: readonly WorkflowRunState[] = [
  "running",
  "waiting",
  "compensating",
  "failed",
  "done",
  "reverted",
  "cancelled",
];

export type WorkflowStepState =
  | "due"
  | "running"
  | "waiting"
  | "done"
  | "skipped"
  | "failed"
  | "compensate_due"
  | "compensating"
  | "compensated"
  | "compensation_failed"
  | "cancelled";

export interface WorkflowRun {
  /** `wfr_…` */
  id: string;
  service: WorkflowService;
  workflow: string;
  title: string;
  state: WorkflowRunState;
  /** The run's key (ids only), "" when it has none. */
  key: string;
  startedBy: string;
  currentStep: string | null;
  error: string | null;
  /** Failed, or a step overdue / its worker lost: a person should look. */
  attention: boolean;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

export interface WorkflowStep {
  index: number;
  name: string;
  /** step | sleep */
  kind: string;
  state: WorkflowStepState;
  attempts: number;
  compensationAttempts: number;
  error: string | null;
  dueAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface WorkflowRunDetail {
  run: WorkflowRun;
  steps: readonly WorkflowStep[];
  upcoming: readonly string[];
  facts: readonly { key: string; value: string }[];
  /** The server's answer (permission and state). */
  canRetry: boolean;
  canCancel: boolean;
}

export interface WorkflowRunQuery {
  service: WorkflowService;
  state?: WorkflowRunState;
  workflow?: string;
  attention?: boolean;
  cursor?: string;
  limit?: number;
}

export interface WorkflowRunPage {
  items: readonly WorkflowRun[];
  nextCursor: string | null;
  /** The service's workflows (the filter list). */
  workflows: readonly { name: string; title: string }[];
}

export interface WorkflowsApi {
  /** `GET /<service>/workflows/runs` — newest first. */
  workflowRuns(query: WorkflowRunQuery): Promise<WorkflowRunPage>;
  /** `GET /<service>/workflows/runs/:id` */
  workflowRun(input: { service: WorkflowService; id: string }): Promise<WorkflowRunDetail>;
  /** `POST /<service>/workflows/runs/:id/retry` */
  retryWorkflowRun(input: {
    service: WorkflowService;
    id: string;
    idempotencyKey: string;
  }): Promise<{ run: WorkflowRun }>;
  /** `POST /<service>/workflows/runs/:id/cancel` — the finished steps are undone. */
  cancelWorkflowRun(input: {
    service: WorkflowService;
    id: string;
    idempotencyKey: string;
  }): Promise<{ run: WorkflowRun }>;
}

/** Open runs still have work ahead (or are being undone). */
export const isOpenWorkflowRun = (s: WorkflowRunState) =>
  s === "running" || s === "waiting" || s === "compensating";
