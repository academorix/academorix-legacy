import { splitDelimited } from "../import-csv";
import { mapRange, textAt } from "./sheet-model";
import type { SheetCell, SheetRange, SheetState } from "./sheet-types";

/*
 * The sheet's clipboard. Excel and Sheets copy a block as tab-separated cells and newline-separated
 * rows, quoting a cell that holds a tab, a line break or a quote. A paste lands at the active cell
 * and is clipped to the grid; read only, masked and locked cells are skipped, and the result counts
 * what was clipped, skipped and kept as text that did not read as the column's kind.
 */

/** A pasted block as rows of cell texts. A single trailing line break (Excel adds one) is not a row. */
export function parseClipboard(text: string): string[][] {
  return splitDelimited(text.replace(/^\uFEFF/, ""), "\t", true);
}

const quoteCell = (v: string) => (/[\t\n\r"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Cell texts as clipboard text: tabs between cells, a line break after each row. */
export const toClipboard = (cells: readonly (readonly string[])[]): string =>
  cells.map((r) => r.map(quoteCell).join("\t")).join("\r\n");

/** The cells of a range as clipboard text (Ctrl+C). Masked cells copy as shown, never unmasked. */
export function copyRange(s: SheetState, range: SheetRange): string {
  const rows: string[][] = [];
  for (let row = range.r0; row <= range.r1; row++) {
    const cells: string[] = [];
    for (let col = range.c0; col <= range.c1; col++) cells.push(textAt(s, row, col));
    rows.push(cells);
  }
  return toClipboard(rows);
}

export interface PasteResult {
  sheet: SheetState;
  /** Cells written (some may be kept as flagged text). */
  applied: number;
  /** Cells skipped because they are read only, masked or locked. */
  locked: number;
  /** Cells of the block that fell outside the grid. */
  clipped: number;
}

/**
 * Paste `text` with its top-left at `anchor`. One copied cell pasted over a selection fills the
 * whole selection (as spreadsheets do); a block lands once, clipped to the grid, as one undo step.
 */
export function pasteBlock(
  s: SheetState,
  text: string,
  anchor: SheetCell,
  selection?: SheetRange,
): PasteResult {
  const block = parseClipboard(text);
  const width = Math.max(0, ...block.map((r) => r.length));
  if (block.length === 0 || width === 0) return { sheet: s, applied: 0, locked: 0, clipped: 0 };

  if (block.length === 1 && width === 1 && selection) {
    const out = mapRange(s, selection, () => block[0]![0] ?? "");
    return { ...out, clipped: 0 };
  }
  const lastRow = Math.min(anchor.row + block.length - 1, s.rows.length - 1);
  const lastCol = Math.min(anchor.col + width - 1, s.columns.length - 1);
  const total = block.reduce((n, r) => n + r.length, 0);
  const range: SheetRange = { r0: anchor.row, c0: anchor.col, r1: lastRow, c1: lastCol };
  const out = mapRange(s, range, (row, col) => block[row - anchor.row]?.[col - anchor.col] ?? "");
  // Cells of the block inside the grid, whether or not a cell took them.
  const inside = block.reduce(
    (n, r, i) =>
      n + (anchor.row + i > lastRow ? 0 : r.filter((_, j) => anchor.col + j <= lastCol).length),
    0,
  );
  return { ...out, clipped: total - inside };
}
