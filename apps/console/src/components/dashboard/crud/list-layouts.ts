/*
 * The list's other layouts and in-place edits (R1-34), as pure rules: which layouts a list offers,
 * which one a person gets, how a board splits rows into columns and whether a card may move, how
 * rows land on a calendar, and what a key does inside an in-place edit. No React here:
 * `list-layouts.test.ts` runs it.
 */
import type { ListLayout } from "./list-model";

/** The only costs a board move or an in-place edit may declare: nothing is lost, or it can be put back. */
export type FreeCost = "free" | "reversible";
const FREE_COSTS: readonly string[] = ["free", "reversible"];
export const isFreeCost = (cost: unknown): cost is FreeCost =>
  typeof cost === "string" && FREE_COSTS.includes(cost);

// --- which layouts ----------------------------------------------------------------------------

/** What a list says it supports. Table is always there; Cards unless the list turns it off. */
export interface LayoutDeclaration {
  cards?: boolean;
  /** Present = the list can be a board (it names the field it groups by). */
  board?: { groupBy: string; columns: readonly unknown[] } | null;
  /** Present = the list can be a calendar (it names the date field). */
  calendar?: { dateField: string } | null;
}

/** The layouts the view switch offers, in a fixed order. A board without columns is not offered. */
export function offeredLayouts(d: LayoutDeclaration | undefined): ListLayout[] {
  const out: ListLayout[] = ["table"];
  if (d?.cards !== false) out.push("cards");
  if (d?.board && d.board.groupBy && d.board.columns.length > 0) out.push("board");
  if (d?.calendar && d.calendar.dateField) out.push("calendar");
  return out;
}

/** The layout on screen: the wanted one when offered, else Table. */
export function resolveLayout(
  wanted: ListLayout | null | undefined,
  offered: readonly ListLayout[],
): ListLayout {
  return wanted && offered.includes(wanted) ? wanted : "table";
}

/** A saved layout read back from storage: only a layout name is kept. */
export function sanitizeLayoutPref(
  raw: unknown,
  offered: readonly ListLayout[],
): ListLayout | null {
  return typeof raw === "string" && (offered as readonly string[]).includes(raw)
    ? (raw as ListLayout)
    : null;
}

// --- board ------------------------------------------------------------------------------------

export interface BoardColumnShape {
  id: string;
  label: string;
}

export interface BoardColumnRows<T> extends BoardColumnShape {
  rows: T[];
}

/** Id of the trailing column for rows whose value is none of the declared columns. */
export const BOARD_OTHER = "__other";

/**
 * Columns from the grouping field's values: the declared ones in their order (empty ones stay, a
 * board shows every state), then one trailing column for rows whose value is not declared.
 */
export function boardColumns<T>(
  rows: readonly T[],
  columns: readonly BoardColumnShape[],
  columnOf: (row: T) => string,
  otherLabel: string,
): BoardColumnRows<T>[] {
  const out: BoardColumnRows<T>[] = columns.map((c) => ({ ...c, rows: [] }));
  const byId = new Map(out.map((c) => [c.id, c]));
  const other: BoardColumnRows<T> = { id: BOARD_OTHER, label: otherLabel, rows: [] };
  for (const r of rows) (byId.get(columnOf(r)) ?? other).rows.push(r);
  return other.rows.length > 0 ? [...out, other] : out;
}

export interface BoardMoveRule<T> {
  /** Declared by the list: only a free or reversible action may move a card. */
  cost: unknown;
  /** Why this card cannot go to that column, or null when it can. */
  canMove: (row: T, to: string) => string | null;
}

export type BoardMovePlan =
  | { kind: "none" }
  | { kind: "blocked"; reason: string }
  | { kind: "move" };

/** Is the board read-only? It is unless the list declared a move whose cost is free or reversible. */
export const boardIsReadOnly = (move: { cost: unknown } | undefined | null): boolean =>
  !move || !isFreeCost(move.cost);

/** What dropping `row` (now in `from`) onto `to` does. A read-only board never moves a card. */
export function planBoardMove<T>(
  move: BoardMoveRule<T> | undefined | null,
  row: T,
  from: string,
  to: string,
): BoardMovePlan {
  if (!move || boardIsReadOnly(move) || from === to || to === BOARD_OTHER) return { kind: "none" };
  const reason = move.canMove(row, to);
  return reason ? { kind: "blocked", reason } : { kind: "move" };
}

// --- calendar ---------------------------------------------------------------------------------

export type CalendarMode = "week" | "month";

/** `YYYY-MM-DD` from a date or date-time string when it is a real day, else null. */
export function dayOf(value: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d
    ? `${m[1]}-${m[2]}-${m[3]}`
    : null;
}

export interface Placed<T> {
  row: T;
  day: string;
}

/** Rows placed on their date; rows with no usable date are counted, never dropped silently. */
export function placeByDate<T>(
  rows: readonly T[],
  dateOf: (row: T) => string | null | undefined,
): { placed: Placed<T>[]; unplaced: number } {
  const placed: Placed<T>[] = [];
  let unplaced = 0;
  for (const row of rows) {
    const day = dayOf(dateOf(row));
    if (day) placed.push({ row, day });
    else unplaced += 1;
  }
  return { placed, unplaced };
}

/** The day a calendar opens on: the first placed day on or after `today`, else the latest one before it. */
export function openingDay(days: readonly string[], today: string): string {
  const sorted = [...days].sort();
  return sorted.find((d) => d >= today) ?? sorted[sorted.length - 1] ?? today;
}

// --- in-place edit ----------------------------------------------------------------------------

export type EditKey = "Enter" | "Escape" | "Blur";

export type EditOutcome =
  | { kind: "save"; value: string }
  | { kind: "cancel" }
  | { kind: "invalid"; message: string }
  | { kind: "keep" };

/**
 * What a key does in an open edit: Enter saves what was typed (nothing changed = just close),
 * Escape throws it away, leaving the field saves like Enter. A failed `validate` keeps the edit
 * open with its message.
 */
export function editOutcome(
  key: EditKey | string,
  draft: string,
  original: string,
  validate?: (draft: string) => string | null,
): EditOutcome {
  if (key === "Escape") return { kind: "cancel" };
  if (key !== "Enter" && key !== "Blur") return { kind: "keep" };
  const value = draft.trim();
  if (value === original.trim()) return { kind: "cancel" };
  const message = validate?.(value) ?? null;
  if (message) return key === "Blur" ? { kind: "cancel" } : { kind: "invalid", message };
  return { kind: "save", value };
}

/**
 * First and last name from one typed name. What was not touched stays: a draft that still starts
 * with the old first name keeps it (the rest is the last name), one that still ends with the old
 * last name keeps that; otherwise the first word is the first name and the rest the last.
 */
export function splitName(
  draft: string,
  old: { firstName: string; lastName: string },
): { firstName: string; lastName: string } | null {
  const text = draft.trim().replace(/\s+/g, " ");
  if (!text) return null;
  const first = old.firstName.trim();
  const last = old.lastName.trim();
  if (first && text.startsWith(`${first} `)) {
    return { firstName: first, lastName: text.slice(first.length + 1) };
  }
  if (last && text.endsWith(` ${last}`)) {
    return { firstName: text.slice(0, text.length - last.length - 1), lastName: last };
  }
  const i = text.indexOf(" ");
  return i < 0
    ? { firstName: text, lastName: last }
    : { firstName: text.slice(0, i), lastName: text.slice(i + 1) };
}
