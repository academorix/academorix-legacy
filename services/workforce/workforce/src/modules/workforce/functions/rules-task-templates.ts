import { InvalidInputError } from "@academorix/domain";

import type { WorkforceTaskState } from "../../../../../../platform/service-kit/contracts/workforce";
import { cleanTitle } from "./rules-tasks";

/*
 * Task templates and opening / closing checklists (ACA-937, R1-113): pure, no I/O. A template is a
 * named, ordered list of task lines the academy reuses. Kind `tasks` is any set of duty tasks; kind
 * `opening` or `closing` is a venue's checklist for the first or last shift of the day. Applying a
 * template to a shift writes one duty task per line on that shift, for whoever is on it.
 *
 * Exported signatures (keep this block current):
 *
 *   TASK_TEMPLATE_KINDS                   the closed list of TaskTemplateKind
 *   type TaskTemplateKind = "tasks" | "opening" | "closing"
 *   type ChecklistKind = "opening" | "closing"
 *   TEMPLATE_NAME_MAX = 80                the longest name
 *   TEMPLATE_ITEMS_MAX = 30               the most lines one template holds
 *   cleanTemplateName(v: unknown): string                      trimmed, 1..80, one line
 *   cleanTemplateKind(v: unknown): TaskTemplateKind
 *   cleanItems(v: unknown): string[]                           1..30 lines, each a task title
 *   checkKindVenue(kind, venueId | null): void                 an opening / closing list names its venue
 *   checklistOf(kind): ChecklistKind | null                    the checklist a template's tasks belong to
 *   fitsShift(template, shiftVenueId): boolean                 a venue's template goes on that venue's shifts
 *   groupChecklists(tasks): ChecklistGroup[]                   checklist tasks by shift and template, with progress
 */

export type TaskTemplateKind = "tasks" | "opening" | "closing";
export type ChecklistKind = "opening" | "closing";

export const TASK_TEMPLATE_KINDS = [
  "tasks",
  "opening",
  "closing",
] as const satisfies readonly TaskTemplateKind[];

/** `true` when the list holds every member of the union (checked at the type level). */
type Complete<U, L extends readonly unknown[]> = [Exclude<U, L[number]>] extends [never]
  ? true
  : false;
const listIsComplete: Complete<TaskTemplateKind, typeof TASK_TEMPLATE_KINDS> = true;
void listIsComplete;

export const TEMPLATE_NAME_MAX = 80;
export const TEMPLATE_ITEMS_MAX = 30;

const KINDS: ReadonlySet<string> = new Set(TASK_TEMPLATE_KINDS);
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** A template's name: trimmed text of 1 to TEMPLATE_NAME_MAX characters on one line. */
export function cleanTemplateName(v: unknown): string {
  if (typeof v !== "string") throw new InvalidInputError("name must be text");
  const t = v.trim();
  if (!t) throw new InvalidInputError("name is required");
  if (t.length > TEMPLATE_NAME_MAX)
    throw new InvalidInputError(`name is at most ${TEMPLATE_NAME_MAX} characters`);
  if (CONTROL.test(t)) throw new InvalidInputError("name is one line of text");
  return t;
}

export function cleanTemplateKind(v: unknown): TaskTemplateKind {
  if (typeof v !== "string" || !KINDS.has(v))
    throw new InvalidInputError("kind is tasks, opening or closing");
  return v as TaskTemplateKind;
}

/** The lines: 1 to TEMPLATE_ITEMS_MAX task titles, each cleaned as a task title, in the given order. */
export function cleanItems(v: unknown): string[] {
  if (!Array.isArray(v)) throw new InvalidInputError("items must be a list");
  if (v.length === 0) throw new InvalidInputError("a template needs at least one line");
  if (v.length > TEMPLATE_ITEMS_MAX)
    throw new InvalidInputError(`a template holds at most ${TEMPLATE_ITEMS_MAX} lines`);
  return v.map((item) => cleanTitle(item));
}

/** An opening or closing checklist belongs to one venue; a plain task set may name one or none. */
export function checkKindVenue(kind: TaskTemplateKind, venueId: string | null): void {
  if (kind !== "tasks" && venueId === null)
    throw new InvalidInputError("an opening or closing checklist needs its venue");
}

/** The checklist a template's tasks belong to; null for a plain task set. */
export function checklistOf(kind: TaskTemplateKind): ChecklistKind | null {
  return kind === "tasks" ? null : kind;
}

/** A template with a venue goes only on that venue's shifts; one with none goes on any shift. */
export function fitsShift(template: { venueId: string | null }, shiftVenueId: string): boolean {
  return template.venueId === null || template.venueId === shiftVenueId;
}

export interface ChecklistTask {
  id: string;
  shiftId: string | null;
  templateId: string | null;
  checklist: ChecklistKind | null;
  position: number | null;
  state: WorkforceTaskState;
}

export interface ChecklistGroup<T extends ChecklistTask = ChecklistTask> {
  shiftId: string;
  templateId: string;
  checklist: ChecklistKind;
  /** Live (not cancelled) lines, in template order. */
  tasks: T[];
  total: number;
  done: number;
  /** Every live line is done (and there is at least one). */
  complete: boolean;
}

/**
 * Checklist tasks grouped by shift and template, lines in template order. Tasks that are not on a
 * checklist (no shift, no template or no checklist kind) and cancelled lines are left out; a group
 * whose lines were all cancelled is dropped. Groups come out opening before closing, then by shift id.
 */
export function groupChecklists<T extends ChecklistTask>(tasks: readonly T[]): ChecklistGroup<T>[] {
  const groups = new Map<string, ChecklistGroup<T>>();
  for (const t of tasks) {
    if (t.state === "cancelled" || !t.shiftId || !t.templateId || !t.checklist) continue;
    const key = `${t.shiftId}\u0000${t.templateId}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        shiftId: t.shiftId,
        templateId: t.templateId,
        checklist: t.checklist,
        tasks: [],
        total: 0,
        done: 0,
        complete: false,
      };
      groups.set(key, g);
    }
    g.tasks.push(t);
  }
  const order: Record<ChecklistKind, number> = { opening: 0, closing: 1 };
  return [...groups.values()]
    .map((g) => {
      const lines = [...g.tasks].sort(
        (a, b) => (a.position ?? 0) - (b.position ?? 0) || a.id.localeCompare(b.id),
      );
      const done = lines.filter((l) => l.state === "done").length;
      return { ...g, tasks: lines, total: lines.length, done, complete: done === lines.length };
    })
    .sort(
      (a, b) =>
        order[a.checklist] - order[b.checklist] ||
        a.shiftId.localeCompare(b.shiftId) ||
        a.templateId.localeCompare(b.templateId),
    );
}
