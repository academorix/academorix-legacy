import type { RegisterRow } from "@academorix/api";

/*
 * Registers, as plain functions (R1-49): the marks of one session register and the figures over the
 * registers list. No React, so the keyboard rules and the counts are tested on their own.
 * Nothing here talks to the server; the screen saves through the existing hooks.
 */

export type MarkStatus = "present" | "late" | "absent" | "excused";
export const MARK_STATUSES: readonly MarkStatus[] = ["present", "late", "absent", "excused"];
export type Marks = Readonly<Record<string, MarkStatus>>;

/** The status one key sets while a row has focus (P, L, A, E); null for every other key. */
export function statusForKey(key: string): MarkStatus | null {
  switch (key.toLowerCase()) {
    case "p":
      return "present";
    case "l":
      return "late";
    case "a":
      return "absent";
    case "e":
      return "excused";
    default:
      return null;
  }
}

/** Where focus goes for an arrow, Home or End key in a list of `length` rows; null for other keys. */
export function focusStep(index: number, key: string, length: number): number | null {
  if (length <= 0) return null;
  const last = length - 1;
  switch (key) {
    case "ArrowDown":
      return Math.min(index + 1, last);
    case "ArrowUp":
      return Math.max(index - 1, 0);
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return null;
  }
}

/** The row to move to after marking `index`: the next one not yet marked, else the next row, else stay. */
export function advanceAfterMark(ids: readonly string[], marks: Marks, index: number): number {
  for (let i = index + 1; i < ids.length; i += 1) if (!marks[ids[i]!]) return i;
  return Math.min(index + 1, ids.length - 1);
}

/** Every athlete not yet marked takes `status`; marks already taken stay as they are. */
export function markRest(ids: readonly string[], marks: Marks, status: MarkStatus): Marks {
  return { ...Object.fromEntries(ids.map((id) => [id, status])), ...marks };
}

/** How many athletes `markRest` would change: the ones with no mark yet. */
export function unmarkedCount(ids: readonly string[], marks: Marks): number {
  return ids.filter((id) => !marks[id]).length;
}

/** The same marks, athlete by athlete. */
export function sameMarks(a: Marks, b: Marks): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (a[k] !== b[k]) return false;
  return true;
}

export interface Tally {
  present: number;
  late: number;
  absent: number;
  excused: number;
  unmarked: number;
  marked: number;
}

/** The counts for the people on the roster only (a mark for someone who left the team is not counted). */
export function tallyMarks(ids: readonly string[], marks: Marks): Tally {
  const t: Tally = { present: 0, late: 0, absent: 0, excused: 0, unmarked: 0, marked: 0 };
  for (const id of ids) {
    const s = marks[id];
    if (!s) t.unmarked += 1;
    else {
      t[s] += 1;
      t.marked += 1;
    }
  }
  return t;
}

/** Who came: present plus late over everyone marked, as a share 0 to 1; null when nobody is marked yet. */
export function turnout(t: Pick<Tally, "present" | "late" | "marked">): number | null {
  return t.marked ? (t.present + t.late) / t.marked : null;
}

export interface RegisterFigures {
  /** Registers still to take or finish (open and late). */
  toTake: number;
  late: number;
  submitted: number;
  confirmed: number;
  /** Athletes present across the registers that have marks; and how many were marked. */
  present: number;
  marked: number;
}

/** The figures over the registers in view, from the rows as the server returned them. */
export function registerFigures(rows: readonly RegisterRow[]): RegisterFigures {
  const f: RegisterFigures = {
    toTake: 0,
    late: 0,
    submitted: 0,
    confirmed: 0,
    present: 0,
    marked: 0,
  };
  for (const r of rows) {
    if (r.status === "open" || r.status === "late") f.toTake += 1;
    if (r.status === "late") f.late += 1;
    if (r.status === "submitted") f.submitted += 1;
    if (r.status === "confirmed") f.confirmed += 1;
    f.present += r.present;
    f.marked += r.marked;
  }
  return f;
}

/** A count chip of the register: everyone, the ones not marked yet, or one mark. */
export type RowFilter = "all" | "unmarked" | MarkStatus;

/** The athletes a count chip shows, in roster order. */
export function idsInFilter(ids: readonly string[], marks: Marks, filter: RowFilter): string[] {
  if (filter === "all") return [...ids];
  if (filter === "unmarked") return ids.filter((id) => !marks[id]);
  return ids.filter((id) => marks[id] === filter);
}

/**
 * The board's "10 more athletes · all marked present": after the first `keep` rows, athletes
 * marked present with no note fold into one line; anything else (not marked, late, absent,
 * excused, a note) stays a row. Roster order is kept. Folding one row saves nothing, so fewer
 * than two never fold.
 */
export function foldPresent(
  ids: readonly string[],
  marks: Marks,
  notes: Readonly<Record<string, string>>,
  keep = 5,
): { shown: string[]; folded: string[] } {
  const shown: string[] = [];
  const folded: string[] = [];
  ids.forEach((id, i) => {
    const quiet = marks[id] === "present" && !(notes[id] ?? "").trim();
    if (i >= keep && quiet) folded.push(id);
    else shown.push(id);
  });
  return folded.length >= 2 ? { shown, folded } : { shown: [...ids], folded: [] };
}

/**
 * A coach's register list (the board's left pane): today's registers first, earliest first, then the
 * earlier ones, newest first. `dayOf` is the academy's calendar day of an instant.
 */
export function registerDays<R extends { session: { event: { startsAt: string } } }>(
  rows: readonly R[],
  today: string,
  dayOf: (iso: string) => string,
): { today: R[]; earlier: R[] } {
  const at = (r: R) => Date.parse(r.session.event.startsAt);
  const mine = rows.filter((r) => dayOf(r.session.event.startsAt) === today);
  const before = rows.filter((r) => dayOf(r.session.event.startsAt) < today);
  return {
    today: mine.sort((a, b) => at(a) - at(b)),
    earlier: before.sort((a, b) => at(b) - at(a)),
  };
}

/** The register the pane opens on: today's first one still to take, else today's first, else the newest. */
export function firstRegister<R extends { status: string }>(days: {
  today: readonly R[];
  earlier: readonly R[];
}): R | null {
  const toTake = (r: R) => r.status === "open" || r.status === "late";
  return (
    days.today.find(toTake) ?? days.today[0] ?? days.earlier.find(toTake) ?? days.earlier[0] ?? null
  );
}
