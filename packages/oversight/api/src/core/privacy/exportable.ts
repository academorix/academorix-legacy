import type { ReportCell } from "../../contracts/reports";

/*
 * What a file made from a table may hold: the rule that keeps an export from carrying more than the
 * screen may show. Pure and dependency-free like the rest of the privacy module: `services/oversight`
 * runs the same function over the table it is about to write (ADR 0010). It throws its own
 * `ExportViolation`; the caller turns that into the wire error (`suppression_violation`).
 *
 * A violation is a bug on the server's side, never the caller's: the job fails and no file exists.
 *  - a count of children under the floor that was not cut;
 *  - a figure about children that is not a typed, suppressed cell (a raw number in a column about children);
 *  - a reference to a child anywhere.
 * (A safety count is what the screen shows: banded below an office, exact from an office up.)
 */

export type ExportableCell = ReportCell | { kind: "text"; text: string };

export interface ExportableColumn {
  /** The column holds figures about children: only counts, rates, banded safety counts and words. */
  children?: boolean;
}

export interface ExportableTable {
  blocks: readonly {
    columns: readonly ExportableColumn[];
    rows: readonly (readonly ExportableCell[])[];
  }[];
}

/** The three ways a file can break the rule. */
export type ExportViolationRule =
  | "an unbanded small count"
  | "a figure about children that is not suppressed"
  | "a reference to a child";

export class ExportViolation extends Error {
  readonly rule: ExportViolationRule;
  constructor(rule: ExportViolationRule) {
    super(`The file would break a privacy rule (${rule}).`);
    this.name = "ExportViolation";
    this.rule = rule;
  }
}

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

/** The first rule the table breaks, or `null` when it is safe to write. */
export function exportViolationOf(table: ExportableTable, floor: number): ExportViolation | null {
  for (const block of table.blocks)
    for (const row of block.rows)
      for (const [at, cell] of row.entries()) {
        const column = block.columns[at];
        if (cell.kind === "count" && cell.value.kind === "value" && cell.value.n < floor)
          return new ExportViolation("an unbanded small count");
        if (column?.children && !CHILD_SAFE.has(cell.kind))
          return new ExportViolation("a figure about children that is not suppressed");
        if (cell.kind === "text" && CHILD_REFERENCE.test(cell.text))
          return new ExportViolation("a reference to a child");
      }
  return null;
}

/** Throws an `ExportViolation` when the table breaks a rule. */
export function assertExportable(table: ExportableTable, floor: number): void {
  const violation = exportViolationOf(table, floor);
  if (violation) throw violation;
}
