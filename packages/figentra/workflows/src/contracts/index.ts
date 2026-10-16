/**
 * Types and constants of @academorix/workflows: no runtime behaviour beyond constants.
 * The design: docs/plans/workflows.md (backlog 14.15) and docs/adr/0026-durable-workflows.md.
 */

/** A JSON value: every input, output, compensate input and event payload must be one. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** `"500ms"`, `"30s"`, `"10m"`, `"2h"`, `"1d"`, or milliseconds. */
export type Duration = number | `${number}${"ms" | "s" | "m" | "h" | "d"}`;

/** Who started a run: copied from the caller's AuthData by the service, never from input. */
export interface WorkflowActor {
  /** `usr_…`, or null for a system actor (a subscriber, a cron). */
  userId: string | null;
  /** Shown in the console's run view ("Registration", "Reem Haddad"). */
  name: string;
}

export type RunState =
  | "running"
  | "waiting"
  | "compensating"
  | "done"
  | "failed"
  | "reverted"
  | "cancelled";

/** Open runs still have work ahead; the others are final (`failed` waits for a person). */
export const OPEN_RUN_STATES: readonly RunState[] = ["running", "waiting", "compensating"];
export const FINAL_RUN_STATES: readonly RunState[] = ["done", "reverted", "cancelled"];
export const RUN_STATES: readonly RunState[] = [...OPEN_RUN_STATES, "failed", ...FINAL_RUN_STATES];

export type StepState =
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

export type StepKind = "step" | "sleep";

export type Backoff = "fixed" | "exponential";

export interface StepOptions {
  /** Retries after the first attempt (default 0: one attempt). */
  maxRetries?: number;
  /** Wait before the first retry (default `"30s"`). */
  retryInterval?: Duration;
  /** `exponential` (default) doubles the wait each retry; `fixed` keeps it. */
  backoff?: Backoff;
  /** Cap on one wait between retries (default `"1h"`). */
  maxRetryInterval?: Duration;
  /**
   * A deadline for the step (sync: from its first attempt; async: for its completion). Past it
   * the step fails permanently and the run compensates. It does not stop code already running.
   */
  timeout?: Duration;
  /**
   * The step waits for `completeStep(key, output)` / `failStep(key, reason)` after its invoke
   * returns — a webhook, a subscriber or a person completes it.
   */
  async?: boolean;
  /** Never compensate this step, even when it has a compensation. */
  noCompensation?: boolean;
  /** A permanent failure of this step does not stop the run: its output is `undefined`. */
  continueOnPermanentFailure?: boolean;
  /**
   * Default true: a step whose worker stopped mid-attempt (its transaction rolled back) is put
   * back to `due` by the sweeper. False: such a step fails and the run compensates — for a step
   * whose outside effect (a charge, a send) must never run twice even with an idempotency key.
   */
  idempotent?: boolean;
}

/** A lifecycle event (logs, tracing). Ids and names only — never an input or output. */
export interface WorkflowLifecycleEvent {
  type:
    | "run.started"
    | "run.done"
    | "run.failed"
    | "run.reverted"
    | "run.cancelled"
    | "step.succeeded"
    | "step.retrying"
    | "step.failed"
    | "step.compensated"
    | "step.compensation_failed"
    | "step.recovered";
  service: string;
  tenantId: string;
  workflow: string;
  runId: string;
  step?: string;
  attempt?: number;
  error?: string;
}

/* ---- the console's view (wire-safe: plain strings and numbers) ---------------------------- */

export interface WorkflowStepView {
  index: number;
  name: string;
  kind: StepKind;
  state: StepState;
  attempts: number;
  compensationAttempts: number;
  /** The last error (truncated); never an input or output. */
  error: string | null;
  /** When it is next due (a retry, a timer's wake-up, an async step's deadline). */
  dueAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface WorkflowRunSummary {
  /** `wfr_…` */
  id: string;
  workflow: string;
  /** The workflow's title for people ("WhatsApp delivery check"). */
  title: string;
  state: RunState;
  /** The run's key when the caller gave one (`provision:scp_…`) — ids only. */
  key: string;
  startedBy: string;
  /** The step the run is on, or the one that failed. */
  currentStep: string | null;
  error: string | null;
  /** Needs a person: failed, or overdue (a step past its lease or due long ago). */
  attention: boolean;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

export interface WorkflowRunDetail extends WorkflowRunSummary {
  steps: WorkflowStepView[];
  /** The step names still ahead (not started), in order. */
  upcoming: string[];
  /** The workflow's own redacted summary of its input (ids and counts), when it defines one. */
  facts: Record<string, string | number | boolean | null>;
  /** The server's answer: a person may retry it now. */
  canRetry: boolean;
  /** The server's answer: a person may cancel it now. */
  canCancel: boolean;
}

export interface WorkflowRunQuery {
  state?: RunState;
  workflow?: string;
  /** Only runs that need a person. */
  attention?: boolean;
  cursor?: string;
  limit?: number;
}

export interface WorkflowRunPage {
  items: WorkflowRunSummary[];
  nextCursor: string | null;
}

/** Engine defaults (exported so tests and docs quote one number). */
export const WORKFLOW_DEFAULTS = {
  retryInterval: "30s",
  maxRetryInterval: "1h",
  /** How long a claimed sync step may run before the sweeper treats its worker as gone. */
  lease: "5m",
  /** A due step this late (or a lease this expired) marks the run for attention. */
  overdue: "15m",
  compensationRetries: 3,
  doneRetention: "30d",
  failedRetention: "90d",
  /** Largest JSON (bytes) a step may store as output or compensate input. */
  maxPayloadBytes: 64 * 1024,
  publishedOutboxRetention: "7d",
} as const;
