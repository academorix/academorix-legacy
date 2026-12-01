import { InvalidInputError, localDateOf, parseIsoDate } from "@academorix/domain";

import type { WorkforceTaskState } from "../../../../../../platform/service-kit/contracts/workforce";

/*
 * The duty-task rules (ACA-1339, the workforce contract's `WorkforceTaskWire`): pure, no I/O.
 * A task is a checklist item on a shift, or for one staff member on a day. On a shift with no person
 * it is for whoever is on that shift now (it follows a swap or a reassignment).
 *
 * Exported signatures (keep this block current):
 *
 *   TASK_STATES                       the closed list of WorkforceTaskState
 *   TASK_TITLE_MAX = 120              the longest title
 *   TASKS_PER_SHIFT_MAX = 50          the most live (open or done) tasks one shift holds
 *   type TaskAction = "done" | "reopen" | "cancel"
 *   cleanTitle(v: unknown): string                                   trimmed, 1..120, one line
 *   resolveDueOn(input): string                                      the task's local due date
 *   isTaskFor(task, staffId, onShifts: ReadonlySet<string>): boolean the task is the person's own
 *   taskTransition(state, action): { state; changed } | "closed"     what an action does to a task
 */

export const TASK_STATES = [
  "open",
  "done",
  "cancelled",
] as const satisfies readonly WorkforceTaskState[];

/** `true` when the list holds every member of the union (checked at the type level). */
type Complete<U, L extends readonly unknown[]> = [Exclude<U, L[number]>] extends [never]
  ? true
  : false;
const listIsComplete: Complete<WorkforceTaskState, typeof TASK_STATES> = true;
void listIsComplete;

export const TASK_TITLE_MAX = 120;
export const TASKS_PER_SHIFT_MAX = 50;

export type TaskAction = "done" | "reopen" | "cancel";

// C0 / C1 control characters (a line break included): a title is one line of the academy's words.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** A title: trimmed text of 1 to TASK_TITLE_MAX characters on one line. */
export function cleanTitle(v: unknown): string {
  if (typeof v !== "string") throw new InvalidInputError("title must be text");
  const t = v.trim();
  if (!t) throw new InvalidInputError("title is required");
  if (t.length > TASK_TITLE_MAX)
    throw new InvalidInputError(`title is at most ${TASK_TITLE_MAX} characters`);
  if (CONTROL.test(t)) throw new InvalidInputError("title is one line of text");
  return t;
}

export interface DueOnInput {
  /** The shift's start, when the task is on a shift. */
  shiftStartsAt: Date | null;
  /** What the request asked for (YYYY-MM-DD), if anything. */
  dueOn: unknown;
  /** The academy's IANA time zone. */
  timeZone: string;
  /** Today's local date in that zone (YYYY-MM-DD). */
  today: string;
}

/**
 * The local date a task is due. On a shift it is the shift's start date (a `dueOn` that says otherwise
 * is refused). With no shift `dueOn` is required and is today or later.
 */
export function resolveDueOn(input: DueOnInput): string {
  const asked =
    input.dueOn === undefined || input.dueOn === null ? null : parseIsoDate(input.dueOn, "dueOn");
  if (input.shiftStartsAt) {
    const d = localDateOf(input.shiftStartsAt, input.timeZone);
    if (asked !== null && asked !== d)
      throw new InvalidInputError("a task on a shift is due on the shift's start date");
    return d;
  }
  if (asked === null) throw new InvalidInputError("dueOn is required for a task with no shift");
  if (asked < input.today) throw new InvalidInputError("dueOn can't be in the past");
  return asked;
}

/**
 * The task is the person's own: named for them, or on a shift they are on now with nobody named.
 * `onShifts` holds the shifts the person has a live (not released) assignment on.
 */
export function isTaskFor(
  task: { staffId: string | null; shiftId: string | null },
  staffId: string,
  onShifts: ReadonlySet<string>,
): boolean {
  if (task.staffId !== null) return task.staffId === staffId;
  return task.shiftId !== null && onShifts.has(task.shiftId);
}

/**
 * What an action does: `done` ticks an open task, `reopen` unticks a done one, `cancel` withdraws an
 * open one. Asking for the state a task is already in changes nothing; anything else is "closed"
 * (a cancelled task can't be ticked or reopened, a done one can't be cancelled).
 */
export function taskTransition(
  state: WorkforceTaskState,
  action: TaskAction,
): { state: WorkforceTaskState; changed: boolean } | "closed" {
  const target: WorkforceTaskState =
    action === "done" ? "done" : action === "reopen" ? "open" : "cancelled";
  if (state === target) return { state, changed: false };
  const from: WorkforceTaskState = action === "reopen" ? "done" : "open";
  return state === from ? { state: target, changed: true } : "closed";
}
