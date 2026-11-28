import { formatCellText, parseCellText, sameValue } from "./sheet-parse";
import {
  MAX_SHEET_ROWS,
  type Edits,
  type Invalid,
  type SheetCell,
  type SheetColumn,
  type SheetRange,
  type SheetRow,
  type SheetSnapshot,
  type SheetState,
  type SheetValue,
} from "./sheet-types";

/*
 * Sheet editor model: the grid's state and every edit as a pure function. Edits are kept beside the
 * original values (a cell back at its original value is no edit), text that does not read as the
 * column's kind is kept as typed and flagged, and every change can be undone. Read only and masked
 * cells, and cells the server locks, are never written. Nothing here touches the DOM, a hook or the
 * network: the grid component and the save call sit on top.
 */

/**
 * Special-category and record-keeping fields a sheet may never edit: medical, safeguarding,
 * clearance and injury data (AGENTS.md PII table). A column whose id names one is refused when the
 * sheet is defined, so no list can offer it by mistake.
 */
const NEVER_IN_A_SHEET = /medic|health|allerg|diagnos|safeguard|clearance|injur|immunis|custody/i;

/** Throws when a column is special-category or a column id repeats. */
export function assertSheetSafe(columns: readonly SheetColumn[]): void {
  const seen = new Set<string>();
  for (const c of columns) {
    if (NEVER_IN_A_SHEET.test(c.id))
      throw new Error(
        `Sheet column "${c.id}" holds special-category data and cannot be in a sheet`,
      );
    if (seen.has(c.id)) throw new Error(`Sheet column "${c.id}" is defined twice`);
    seen.add(c.id);
  }
}

/** A sheet over `rows`; rows past the limit are refused and counted. */
export function createSheet(
  columns: readonly SheetColumn[],
  rows: readonly SheetRow[],
): { sheet: SheetState; refused: number } {
  assertSheetSafe(columns);
  return {
    sheet: {
      columns,
      rows: rows.slice(0, MAX_SHEET_ROWS),
      edits: {},
      invalid: {},
      undo: [],
      redo: [],
    },
    refused: Math.max(rows.length - MAX_SHEET_ROWS, 0),
  };
}

export const snapshotOf = (s: SheetState): SheetSnapshot => ({
  edits: s.edits,
  invalid: s.invalid,
});

/** The value now in a cell: the edit if there is one, else the original. */
export function valueAt(s: SheetState, row: number, col: number): SheetValue {
  const r = s.rows[row];
  const c = s.columns[col];
  if (!r || !c) return null;
  const edited = s.edits[r.id]?.[c.id];
  return edited !== undefined ? edited : (r.values[c.id] ?? null);
}

/** The text a cell shows: what failed to parse as typed, else the value formatted for its kind. */
export function textAt(s: SheetState, row: number, col: number): string {
  const r = s.rows[row];
  const c = s.columns[col];
  if (!r || !c) return "";
  return s.invalid[r.id]?.[c.id]?.text ?? formatCellText(c, valueAt(s, row, col));
}

/** True for read only and masked columns, a locked row, and a cell the server locks. */
export function isLocked(s: SheetState, row: number, col: number): boolean {
  const r = s.rows[row];
  const c = s.columns[col];
  if (!r || !c) return true;
  return (
    c.kind === "readonly" || c.kind === "masked" || r.locked === true || c.locked?.(r) === true
  );
}

function put<T>(
  map: Readonly<Record<string, Readonly<Record<string, T>>>>,
  row: string,
  col: string,
  v: T | undefined,
) {
  const next = { ...map, [row]: { ...map[row] } } as Record<string, Record<string, T>>;
  if (v === undefined) {
    delete next[row]![col];
    if (Object.keys(next[row]!).length === 0) delete next[row];
  } else next[row]![col] = v;
  return next;
}

export type WriteOutcome = "applied" | "locked" | "invalid";

/** One cell written without touching undo; the outcome says what happened. */
function write(
  s: SheetState,
  row: number,
  col: number,
  text: string,
): { state: SheetState; outcome: WriteOutcome } {
  if (isLocked(s, row, col)) return { state: s, outcome: "locked" };
  const r = s.rows[row]!;
  const c = s.columns[col]!;
  const parsed = parseCellText(c, text);
  if (!parsed.ok) {
    const invalid = put<{ text: string; code: typeof parsed.code }>(s.invalid, r.id, c.id, {
      text,
      code: parsed.code,
    });
    return { state: { ...s, invalid }, outcome: "invalid" };
  }
  const invalid = put(s.invalid, r.id, c.id, undefined) as Invalid;
  const same = sameValue(parsed.value, r.values[c.id]);
  const edits = put(s.edits, r.id, c.id, same ? undefined : parsed.value) as Edits;
  return { state: { ...s, edits, invalid }, outcome: "applied" };
}

/** Record the change for undo: the state before goes on the stack and redo is cleared. */
function commit(before: SheetState, after: SheetState): SheetState {
  const same =
    after.edits === before.edits && after.invalid === before.invalid
      ? true
      : JSON.stringify(snapshotOf(before)) === JSON.stringify(snapshotOf(after));
  if (same) return before;
  return { ...after, undo: [...before.undo, snapshotOf(before)], redo: [] };
}

export interface EditResult {
  sheet: SheetState;
  /** Cells written (including ones kept as flagged text). */
  applied: number;
  /** Cells skipped because they are read only, masked or locked. */
  locked: number;
}

/** One cell set from text. */
export function setCell(s: SheetState, cell: SheetCell, text: string): EditResult {
  const { state, outcome } = write(s, cell.row, cell.col, text);
  return {
    sheet: commit(s, state),
    applied: outcome === "locked" ? 0 : 1,
    locked: outcome === "locked" ? 1 : 0,
  };
}

/** The same text into every cell of a range (a typed value over a selection). */
export function applyRange(s: SheetState, range: SheetRange, text: string): EditResult {
  return mapRange(s, range, () => text);
}

/** Empty every cell of a range (Delete). */
export const clearRange = (s: SheetState, range: SheetRange): EditResult =>
  applyRange(s, range, "");

/** Run `textFor(row, col)` over a range as one undo step. */
export function mapRange(
  s: SheetState,
  range: SheetRange,
  textFor: (row: number, col: number) => string,
): EditResult {
  let state = s;
  let applied = 0;
  let locked = 0;
  for (let row = range.r0; row <= range.r1; row++) {
    for (let col = range.c0; col <= range.c1; col++) {
      if (!s.rows[row] || !s.columns[col]) continue;
      const out = write(state, row, col, textFor(row, col));
      state = out.state;
      if (out.outcome === "locked") locked++;
      else applied++;
    }
  }
  return { sheet: commit(s, state), applied, locked };
}

/** Ctrl+D: the top row of the range copied down each column. */
export function fillDown(s: SheetState, range: SheetRange): EditResult {
  return mapRange(s, range, (_row, col) => textAt(s, range.r0, col));
}

/** Ctrl+R: the left column of the range copied across each row. */
export function fillRight(s: SheetState, range: SheetRange): EditResult {
  return mapRange(s, range, (row) => textAt(s, row, range.c0));
}

export const canUndo = (s: SheetState) => s.undo.length > 0;
export const canRedo = (s: SheetState) => s.redo.length > 0;

export function undo(s: SheetState): SheetState {
  const prev = s.undo.at(-1);
  if (!prev) return s;
  return {
    ...s,
    ...prev,
    undo: s.undo.slice(0, -1),
    redo: [...s.redo, snapshotOf(s)],
  };
}

export function redo(s: SheetState): SheetState {
  const next = s.redo.at(-1);
  if (!next) return s;
  return {
    ...s,
    ...next,
    undo: [...s.undo, snapshotOf(s)],
    redo: s.redo.slice(0, -1),
  };
}

/** A range from two corner cells in any order. */
export const rangeOf = (a: SheetCell, b: SheetCell): SheetRange => ({
  r0: Math.min(a.row, b.row),
  c0: Math.min(a.col, b.col),
  r1: Math.max(a.row, b.row),
  c1: Math.max(a.col, b.col),
});
