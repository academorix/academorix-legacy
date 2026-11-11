/*
 * The pure half of the import Validate step's error help (T8 / T13): identical errors grouped
 * into one line, a plain-text version for "Copy errors", and the rows of the downloadable error
 * file. The file holds the person's own uploaded values only; nothing here logs or sends it.
 */

export interface ErrorSourceRow {
  line: number;
  errors: readonly { field?: string; message: string }[];
}

export interface ErrorGroup {
  field?: string;
  /**
   * What is wrong. When the rows' messages differ only by the value they quote
   * (`"Boy" isn't a gender`), the quoted value reads `"…"` so one line covers them all.
   */
  message: string;
  /** File lines in ascending order. */
  lines: readonly number[];
  count: number;
}

/** The message with every quoted value replaced by `"…"`: the grouping key. */
export const generalise = (message: string) => message.replace(/"[^"]*"|“[^”]*”/g, '"…"');

/** One group per distinct column + message (quoted values aside), the largest first. */
export function groupErrors(rows: readonly ErrorSourceRow[]): ErrorGroup[] {
  const groups = new Map<
    string,
    { field?: string; message: string; mixed: boolean; lines: number[] }
  >();
  for (const row of rows) {
    for (const e of row.errors) {
      const key = `${e.field ?? ""}\u0000${generalise(e.message)}`;
      const g = groups.get(key) ?? {
        field: e.field,
        message: e.message,
        mixed: false,
        lines: [],
      };
      if (g.message !== e.message) g.mixed = true;
      if (!g.lines.includes(row.line)) g.lines.push(row.line);
      groups.set(key, g);
    }
  }
  return [...groups.values()]
    .map((g) => ({
      field: g.field,
      message: g.mixed ? generalise(g.message) : g.message,
      lines: g.lines.toSorted((a, b) => a - b),
      count: g.lines.length,
    }))
    .toSorted((a, b) => b.count - a.count || a.lines[0]! - b.lines[0]!);
}

/** A run of line numbers as "2, 4-7, 12", capped so a long list stays one line. */
export function lineRanges(lines: readonly number[], cap = 8): string {
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    let j = i;
    while (j + 1 < lines.length && lines[j + 1] === lines[j]! + 1) j++;
    out.push(j > i ? `${lines[i]}-${lines[j]}` : String(lines[i]));
    i = j + 1;
  }
  return out.length > cap ? `${out.slice(0, cap).join(", ")}…` : out.join(", ");
}

/** The plain-text list "Copy errors" puts on the clipboard: one line per group. */
export function errorsToText(
  groups: readonly ErrorGroup[],
  line: (g: ErrorGroup, lines: string) => string,
): string {
  return groups.map((g) => line(g, lineRanges(g.lines, 20))).join("\n");
}

export interface ErrorFileRow {
  line: number;
  column: string;
  value: string;
  message: string;
}

/**
 * Every error as a row of the error file. `valueAt(line, field)` reads the cell the check saw at
 * that file line (the person's own value), or "" when the error is about the whole row.
 */
export function errorFileRows(
  rows: readonly ErrorSourceRow[],
  valueAt: (line: number, field: string) => string,
): ErrorFileRow[] {
  const out: ErrorFileRow[] = [];
  for (const row of rows.toSorted((a, b) => a.line - b.line)) {
    for (const e of row.errors) {
      out.push({
        line: row.line,
        column: e.field ?? "",
        value: e.field ? valueAt(row.line, e.field) : "",
        message: e.message,
      });
    }
  }
  return out;
}

const cell = (v: string) => {
  // A value that starts like a formula would run in a spreadsheet: keep it as text.
  const safe = /^[=@\t\r]|^[+-](?!\d)/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** The error file as CSV: row number, column, value, what is wrong. */
export function errorFileCsv(
  rows: readonly ErrorFileRow[],
  headers: readonly [string, string, string, string],
): string {
  return [
    headers.map(cell).join(","),
    ...rows.map((r) => [String(r.line), r.column, r.value, r.message].map(cell).join(",")),
  ].join("\r\n");
}
