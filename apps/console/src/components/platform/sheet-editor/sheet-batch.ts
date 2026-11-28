import { valueAt } from "./sheet-model";
import { formatCellText } from "./sheet-parse";
import type { SheetProblem, SheetState, SheetValue } from "./sheet-types";

/*
 * What the sheet saves: the changed cells, checked, as ONE batch. `buildBatch` carries only the
 * cells that differ from the original, per row, with the row's version; the consumer sends it in one
 * call under one idempotency key (the grid never calls the network itself), and the server answers
 * per row (updated, refused, aborted) and writes one audit entry.
 */

export interface ChangedCell {
  rowId: string;
  colId: string;
  before: SheetValue;
  after: SheetValue;
  /** The same two values as the cell shows them, for the review list. */
  beforeText: string;
  afterText: string;
}

/** Every cell whose value differs from the original, in row then column order. */
export function changedCells(s: SheetState): ChangedCell[] {
  const out: ChangedCell[] = [];
  for (const row of s.rows) {
    const edits = s.edits[row.id];
    if (!edits) continue;
    for (const col of s.columns) {
      if (!(col.id in edits)) continue;
      out.push({
        rowId: row.id,
        colId: col.id,
        before: row.values[col.id] ?? null,
        after: edits[col.id] ?? null,
        beforeText: formatCellText(col, row.values[col.id]),
        afterText: formatCellText(col, edits[col.id]),
      });
    }
  }
  return out;
}

/** The first problem of a cell: text that did not read, a missing required value, or the column's own rule. */
export function cellProblem(s: SheetState, row: number, col: number): SheetProblem | null {
  const r = s.rows[row];
  const c = s.columns[col];
  if (!r || !c || c.kind === "readonly" || c.kind === "masked") return null;
  const bad = s.invalid[r.id]?.[c.id];
  if (bad) return { code: bad.code };
  const value = valueAt(s, row, col);
  if (value === null || value === "") return c.required ? { code: "required" } : null;
  const message = c.validate?.(value, r);
  return message ? { code: "custom", message } : null;
}

/** Cells with a problem. Required cells that were empty to begin with count too. */
export function problemCells(s: SheetState): { row: number; col: number; problem: SheetProblem }[] {
  const out: { row: number; col: number; problem: SheetProblem }[] = [];
  s.rows.forEach((_, row) =>
    s.columns.forEach((_c, col) => {
      const problem = cellProblem(s, row, col);
      if (problem) out.push({ row, col, problem });
    }),
  );
  return out;
}

/** Review (and so Save) opens only when something changed and no cell has a problem. */
export const canReview = (s: SheetState): boolean =>
  changedCells(s).length > 0 && problemCells(s).length === 0;

export interface BatchRow {
  id: string;
  version?: number;
  /** Changed values by column id (money as integer minor units, a switch as a boolean). */
  patch: Record<string, SheetValue>;
}

export interface Batch {
  rows: BatchRow[];
  /** Cells changed, for the footer's "N cells changed in M rows". */
  cells: number;
}

/** The changed cells as one batch; empty when nothing changed. Special-category columns cannot exist here. */
export function buildBatch(s: SheetState): Batch {
  const rows: BatchRow[] = [];
  let cells = 0;
  for (const row of s.rows) {
    const edits = s.edits[row.id];
    if (!edits) continue;
    const patch: Record<string, SheetValue> = {};
    for (const col of s.columns) {
      if (col.id in edits) {
        patch[col.id] = edits[col.id] ?? null;
        cells++;
      }
    }
    if (Object.keys(patch).length) rows.push({ id: row.id, version: row.version, patch });
  }
  return { rows, cells };
}
