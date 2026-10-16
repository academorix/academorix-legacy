import type {
  WorkflowRunQuery,
  WorkflowRunState,
  WorkflowService,
  WorkflowStepState,
} from "@academorix/api";

/*
 * Pure model of Settings → Background processes (no React): state → chip lifecycle, step →
 * timeline tone, the list filters → the server query, and readable fallbacks for names the
 * catalogue doesn't know yet. `scripts/workflow-runs.test.mjs` pins it.
 */

export type ChipLifecycle =
  | "active"
  | "inactive"
  | "pending"
  | "archived"
  | "processing"
  | "failed";

export const RUN_LIFECYCLE: Record<WorkflowRunState, ChipLifecycle> = {
  running: "processing",
  waiting: "pending",
  compensating: "processing",
  done: "active",
  failed: "failed",
  reverted: "archived",
  cancelled: "inactive",
};

export const STEP_LIFECYCLE: Record<WorkflowStepState, ChipLifecycle> = {
  due: "pending",
  running: "processing",
  waiting: "pending",
  done: "active",
  skipped: "inactive",
  failed: "failed",
  compensate_due: "pending",
  compensating: "processing",
  compensated: "archived",
  compensation_failed: "failed",
  cancelled: "inactive",
};

export type StepTone = "default" | "current" | "success" | "warning" | "danger" | "muted";

/** Timeline marker status for a step. */
export function stepTone(s: WorkflowStepState): StepTone {
  if (s === "done" || s === "compensated") return "success";
  if (s === "failed" || s === "compensation_failed") return "danger";
  if (s === "running" || s === "compensating") return "current";
  if (s === "due" || s === "waiting" || s === "compensate_due") return "warning";
  return "muted";
}

/** "fall-back" → "Fall back". */
export function humanise(name: string): string {
  const words = name.replace(/[-_]/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The filter value that lists only runs needing a person (failed, overdue, lost worker). */
export const ATTENTION_FILTER = "attention";

/** The state / process filters (ALL = no filter) as the list endpoint's query. */
export function runQuery(
  service: WorkflowService,
  state: string,
  workflow: string,
  all: string,
): Omit<WorkflowRunQuery, "cursor"> {
  return {
    service,
    limit: 50,
    ...(state === ATTENTION_FILTER
      ? { attention: true }
      : state !== all
        ? { state: state as WorkflowRunState }
        : {}),
    ...(workflow !== all ? { workflow } : {}),
  };
}

/** A step's "next at" applies only while it is waiting to run (a retry, a timer, a deadline). */
export const showsDueAt = (s: WorkflowStepState) =>
  s === "due" || s === "waiting" || s === "compensate_due";
