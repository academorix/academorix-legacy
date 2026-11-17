/*
 * The typed field errors of the portal's CSV (no imports: the node test runs this file as it is). The server
 * reads the file and refuses the report with one detail per problem (`details[].reason`, with `row` and
 * `column`; row 1 is the header). This turns the refusal into rows a screen can list, and keeps two rules:
 *
 *   - a name from the file is never echoed back: for `names_not_accepted` the column is never shown (a header
 *     could be anything a person typed), only the row and that a column could hold a name;
 *   - a column is shown only when it is one the form knows (`sport`, `age_band`, `girls`, `boys`, `period`);
 *     any other column of the file is "a column the form does not know".
 */

export const IMPORT_REASONS = [
  "names_not_accepted",
  "bad_header",
  "duplicate_rows",
  "out_of_period",
] as const;
export type ImportReason = (typeof IMPORT_REASONS)[number];

/** The columns the form's CSV has (`period` is optional). */
export const KNOWN_COLUMNS = ["sport", "age_band", "girls", "boys", "period"] as const;
export type KnownColumn = (typeof KNOWN_COLUMNS)[number];

export interface ImportProblem {
  reason: ImportReason;
  /** The line of the file (the header is 1). */
  row?: number;
  /** A column of the form, never a name taken from the file. */
  column?: KnownColumn;
}

interface DetailLike {
  field?: unknown;
  reason?: unknown;
  row?: unknown;
  column?: unknown;
}

const isReason = (value: unknown): value is ImportReason =>
  (IMPORT_REASONS as readonly unknown[]).includes(value);
const isKnown = (value: unknown): value is KnownColumn =>
  (KNOWN_COLUMNS as readonly unknown[]).includes(value);

/** The problems of an uploaded file in a refused report, in the order the server gave; none for another refusal. */
export function importProblemsOf(error: unknown): ImportProblem[] {
  if (typeof error !== "object" || error === null) return [];
  const details = (error as { details?: unknown }).details;
  if (!Array.isArray(details)) return [];
  const out: ImportProblem[] = [];
  for (const d of details as DetailLike[]) {
    if (d?.field !== "importFileId" || !isReason(d.reason)) continue;
    const row =
      typeof d.row === "number" && Number.isInteger(d.row) && d.row > 0 ? d.row : undefined;
    const column =
      d.reason !== "names_not_accepted" && isKnown(d.column)
        ? (d.column as KnownColumn)
        : undefined;
    out.push({
      reason: d.reason,
      ...(row !== undefined ? { row } : {}),
      ...(column ? { column } : {}),
    });
  }
  return out;
}

/** Whether a refusal is about the file (any problem names `importFileId`). */
export const refusesTheFile = (error: unknown): boolean => importProblemsOf(error).length > 0;

/** How many problems are listed before "and N more". */
export const PROBLEMS_SHOWN = 10;

export function shownProblems(problems: readonly ImportProblem[]): {
  shown: readonly ImportProblem[];
  more: number;
} {
  return {
    shown: problems.slice(0, PROBLEMS_SHOWN),
    more: Math.max(0, problems.length - PROBLEMS_SHOWN),
  };
}
