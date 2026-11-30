import type { WorkspaceProfile } from "./staff.function";

/*
 * `staff_task_completed` (spec 054 Requirement 12.1): one event when a staff task finished on the
 * phone: which task, under which Workspace Profile, whether the phone was offline, how long it took.
 * Enums, a boolean and a number only: no person, athlete, amount or name (`redact.ts` refuses them).
 */

export type StaffTask =
  | "check_in"
  | "pickup_verified"
  | "pickup_blocked"
  | "payment_recorded"
  | "athlete_registered"
  | "approval_decided"
  | "expense_decided"
  | "clearance_recorded"
  | "incident_reported";

// Several profiles give the union of tabs (D2); the event names the one that owns the task.
const OWNER_ORDER: Record<StaffTask, readonly WorkspaceProfile[]> = {
  check_in: ["desk", "manager"],
  pickup_verified: ["desk", "manager"],
  pickup_blocked: ["desk", "manager"],
  payment_recorded: ["desk", "manager", "back_office"],
  athlete_registered: ["desk", "manager"],
  approval_decided: ["manager", "back_office", "desk"],
  expense_decided: ["back_office", "manager", "desk"],
  clearance_recorded: ["back_office", "manager", "desk"],
  incident_reported: ["manager", "desk", "back_office"],
};

/** The profile the event carries for a task; null for a member with no Workspace Profile. */
export function staffTaskProfile(
  task: StaffTask,
  held: ReadonlySet<WorkspaceProfile>,
): WorkspaceProfile | null {
  return OWNER_ORDER[task].find((p) => held.has(p)) ?? null;
}

/** Whole milliseconds since `startedAt`, never negative. */
export const durationSince = (startedAt: number, now: number = Date.now()): number =>
  Math.max(0, Math.round(now - startedAt));
