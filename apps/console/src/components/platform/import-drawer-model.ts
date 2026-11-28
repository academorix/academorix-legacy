/*
 * ImportDrawer model: the pure parts of the import stepper — its types, the five steps, the rule
 * that lets a person leave Validate, the Upload checks, and how the Validate rows are ordered. The
 * workbook (sheet-editor/workbook) runs the same steps per sheet and reads this file too.
 */

export interface ImportRowReport {
  line: number;
  label: string;
  detail?: string;
  /** `fix` offers a one-click rewrite of one cell of this row (e.g. "Use U12 Boys"). */
  errors: readonly {
    field?: string;
    message: string;
    fix?: { label: string; field: string; value: string };
  }[];
  warnings: readonly string[];
}

export interface ImportCheck {
  total: number;
  valid: number;
  invalid: number;
  fileErrors: readonly string[];
  ignoredColumns: readonly string[];
  rows: readonly ImportRowReport[];
}

/**
 * What a commit answers. A commit is a background job (row 20.14): a small file finishes inside
 * the request (`created` counts it, with the rows the server could not create and why); a larger
 * one is `queued` — `created` is 0 and the job (`jobId`) reports its progress, and any rows it
 * could not import, here and in the notification centre's "Running" group.
 */
export interface ImportCommitResult {
  created: number;
  skipped: number;
  /** Rows not created, each with a reason safe to show; running the import again retries them. */
  failed?: readonly { line: number; reason: string }[];
  /** Created, but a follow-up (invite, notice) did not all go out. */
  incomplete?: readonly { line: number; reason: string }[];
  jobId?: string | null;
  queued?: boolean;
}

export const IMPORT_STEPS = ["upload", "map", "validate", "confirm", "complete"] as const;
export type ImportStepId = (typeof IMPORT_STEPS)[number];

export const STEP_UPLOAD = 0;
export const STEP_MAP = 1;
export const STEP_VALIDATE = 2;
export const STEP_CONFIRM = 3;
export const STEP_COMPLETE = 4;

/** The select's value for "this field has no column". */
export const NO_COLUMN = "";

/** The message key of the main button on a step. */
export function primaryLabelKey(
  step: number,
): "console.import.start" | "console.import.finish" | "console.import.next" {
  if (step === STEP_CONFIRM) return "console.import.start";
  if (step === STEP_COMPLETE) return "console.import.finish";
  return "console.import.next";
}

/** Back and the step tabs work until the import has run. */
export const canGoBack = (step: number) => step > STEP_UPLOAD && step < STEP_COMPLETE;

/**
 * Next on Validate waits for a checked file with no file-level error and a ready row. An
 * all-or-nothing import (the server refuses a file with errors) also waits for a clean file.
 */
export function canLeaveValidate(report: ImportCheck | null, allOrNothing = false): boolean {
  return (
    report !== null &&
    report.fileErrors.length === 0 &&
    report.valid > 0 &&
    (!allOrNothing || report.invalid === 0)
  );
}

export type UploadProblem = "needCsv" | "noRows" | "tooMany";

/** What stops the Upload step: no text, no data row, or more rows than the importer takes. */
export function uploadProblem(
  csv: string,
  parsed: readonly (readonly string[])[],
  maxRows: number,
): UploadProblem | null {
  if (!csv.trim()) return "needCsv";
  const rows = Math.max(parsed.length - 1, 0);
  if ((parsed[0]?.length ?? 0) === 0 || rows === 0) return "noRows";
  return rows > maxRows ? "tooMany" : null;
}

/** A row the person has to look at: an error or a warning. */
export const needsLook = (row: ImportRowReport) => row.errors.length > 0 || row.warnings.length > 0;

/**
 * The Validate rows: those that need a look first (errors before warnings, then by line), the rest
 * by line after them. `all` is what "Show all N rows" lists; `problems` is the default.
 */
export function orderRows(rows: readonly ImportRowReport[]) {
  const rank = (r: ImportRowReport) => (r.errors.length ? 0 : r.warnings.length ? 1 : 2);
  const all = rows.toSorted((a, b) => rank(a) - rank(b) || a.line - b.line);
  return { all, problems: all.filter(needsLook) };
}

/** One field's column changed in a mapping (`value` is a header index as text, or NO_COLUMN). */
export function withColumn(
  mapping: Readonly<Record<string, number>>,
  field: string,
  value: string,
): Record<string, number> {
  return { ...mapping, [field]: value === NO_COLUMN ? -1 : Number(value) };
}
