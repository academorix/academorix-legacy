import type { ReportCell } from "../contracts/reports";
import type { ReportFormat } from "../contracts/reports";
import { ApiError } from "../core/errors";
import { csvText, utf8 } from "../core/csv";
import { pdfBytes } from "../core/pdf";
import { xlsxBytes, type XlsxCell } from "../core/xlsx";

/*
 * The table an export is made from, the guard that keeps a file from holding more than the screen
 * may show, and the three file formats. A cell is a `ReportCell` (the same typed figures the
 * report pages carry, already cut to the caller's reach and suppressed) or plain text. The file's
 * text for a figure about children comes only from those typed cells: a cut count is the words
 * "Fewer than 6" (the authority's floor), never a number.
 */

export type ExportCell = ReportCell | { kind: "text"; text: string };

export interface ExportColumn {
  id: string;
  label: string;
  /** The column holds figures about children: only counts, rates, banded safety counts and words. */
  children?: boolean;
}

export interface ExportBlock {
  heading?: string;
  columns: readonly ExportColumn[];
  rows: readonly (readonly ExportCell[])[];
}

export interface ExportTable {
  title: string;
  blocks: readonly ExportBlock[];
  /** The surface holds counts and times only (safeguarding). */
  countsAndTimesOnly?: boolean;
}

/** What the words of a cell need from the world: the floor and the names of places. */
export interface CellContext {
  floor: number;
  officeName(id: string): string;
}

export const humanise = (key: string): string => {
  const words = key.replace(/[_.]+/g, " ").replace(/\s+/g, " ").trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : key;
};

/** A reference to a child (`ATH-•••• 7731`): the shape no file of an official ever holds. */
const CHILD_REFERENCE = /\bATH-|[A-Z]{2,4}-•{2,}/;

/** Whether a kind of cell may sit in a column about children. */
const CHILD_SAFE: ReadonlySet<string> = new Set([
  "count",
  "rate",
  "safety",
  "none",
  "text",
  "word",
]);

/**
 * The rules every export keeps, whatever builds it. A violation is a bug on the server's side:
 * the job fails with `suppression_violation` and no file exists.
 * - a count of children under the floor that was not cut;
 * - a figure about children that is not a typed, suppressed cell (a raw number in a column about children);
 * - a reference to a child anywhere.
 * (A safety count is what the screen shows: banded below an office, exact from an office up.)
 */
export function assertExportable(table: ExportTable, floor: number): void {
  const fail = (what: string): never => {
    throw new ApiError(
      "failed_precondition",
      `The file would break a privacy rule (${what}).`,
      [],
      "suppression_violation",
    );
  };
  for (const block of table.blocks)
    for (const row of block.rows)
      row.forEach((cell, at) => {
        const column = block.columns[at];
        if (cell.kind === "count" && cell.value.kind === "value" && cell.value.n < floor)
          fail("an unbanded small count");
        if (column?.children && !CHILD_SAFE.has(cell.kind))
          fail("a figure about children that is not suppressed");
        if (cell.kind === "text" && CHILD_REFERENCE.test(cell.text)) fail("a reference to a child");
      });
}

/** What suppression did to the file: the cells under the floor, and every cell hidden. */
export function suppressionOf(table: ExportTable): { underFloor: number; hidden: number } {
  let underFloor = 0;
  let hidden = 0;
  for (const block of table.blocks)
    for (const row of block.rows)
      for (const cell of row)
        if (cell.kind === "count" && cell.value.kind === "suppressed") {
          hidden += 1;
          if (cell.value.reason === "floor") underFloor += 1;
        }
  return { underFloor, hidden };
}

export const rowCount = (table: ExportTable): number =>
  table.blocks.reduce((n, b) => n + b.rows.length, 0);

/** A cell as the file's text. */
export function cellText(cell: ExportCell, ctx: CellContext): string {
  switch (cell.kind) {
    case "text":
      return cell.text;
    case "number":
      return String(cell.n);
    case "percent":
      return `${cell.pct}%`;
    case "count":
      return cell.value.kind === "value" ? String(cell.value.n) : `Fewer than ${ctx.floor}`;
    case "rate":
      return cell.value.kind === "value" ? `${cell.value.pct}%` : "Too few to show";
    case "safety":
      if (cell.value.kind === "exact") return String(cell.value.n);
      return cell.value.band === "none"
        ? "None"
        : cell.value.band === "under"
          ? `Fewer than ${cell.value.floor}`
          : `${cell.value.floor} or more`;
    case "minutes":
      return `${cell.n} min`;
    case "days":
      return `${cell.n} days`;
    case "date":
      return cell.date;
    case "office":
      return ctx.officeName(cell.id);
    case "academy":
      return cell.academy.name.en;
    case "sport":
      return humanise(cell.sport);
    case "age":
      return humanise(cell.band);
    case "word":
      return humanise(cell.key);
    case "none":
      return "";
  }
}

/** A cell for a workbook: a figure stays a number, everything else is text. */
function cellValue(cell: ExportCell, ctx: CellContext): XlsxCell {
  if (cell.kind === "number") return cell.n;
  if (cell.kind === "count" && cell.value.kind === "value") return cell.value.n;
  const text = cellText(cell, ctx);
  return text === "" ? null : text;
}

/** Every block one under the other: its heading, its column names, its rows, a blank line. */
function flatten(table: ExportTable, ctx: CellContext) {
  const lines: { head: boolean; cells: string[] }[] = [];
  table.blocks.forEach((block, i) => {
    if (i > 0) lines.push({ head: false, cells: [] });
    if (block.heading) lines.push({ head: true, cells: [block.heading] });
    lines.push({ head: true, cells: block.columns.map((c) => c.label) });
    for (const row of block.rows)
      lines.push({ head: false, cells: row.map((c) => cellText(c, ctx)) });
  });
  return lines;
}

export const CONTENT_TYPES: Readonly<Record<ReportFormat, string>> = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
};

export const EXTENSIONS: Readonly<Record<ReportFormat, string>> = {
  csv: "csv",
  xlsx: "xlsx",
  pdf: "pdf",
};

/** The bytes of the file in a format. */
export function fileBytes(table: ExportTable, format: ReportFormat, ctx: CellContext): Uint8Array {
  if (format === "csv") {
    const [first] = table.blocks;
    if (table.blocks.length === 1 && first && !first.heading)
      return utf8(
        csvText(
          first.columns.map((c) => c.label),
          first.rows.map((r) => r.map((c) => cellText(c, ctx))),
        ),
      );
    const lines = flatten(table, ctx);
    return utf8(
      csvText(
        lines[0]?.cells ?? [],
        lines.slice(1).map((l) => l.cells),
      ),
    );
  }
  if (format === "xlsx") {
    const [first] = table.blocks;
    if (table.blocks.length === 1 && first && !first.heading)
      return xlsxBytes(
        table.title,
        first.columns.map((c) => c.label),
        first.rows.map((r) => r.map((c) => cellValue(c, ctx))),
      );
    const lines = flatten(table, ctx);
    return xlsxBytes(
      table.title,
      lines[0]?.cells ?? [],
      lines.slice(1).map((l) => l.cells),
    );
  }
  return pdfBytes(
    table.title,
    flatten(table, ctx).map((l) => l.cells.join("  |  ")),
  );
}
