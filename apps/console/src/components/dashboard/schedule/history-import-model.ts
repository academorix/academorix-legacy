/*
 * The pure part of the history import (R1-52): how a checked row of past sessions or past
 * attendance reads in the errors list, and which kind of import a route is.
 */

export type HistoryKind = "sessions" | "attendance";

export interface HistoryRowInput {
  line: number;
  raw: Readonly<Record<string, string>>;
  errors: readonly { field: string; message: string }[];
  exists: boolean;
}

export interface HistoryCheckRow {
  line: number;
  label: string;
  detail?: string;
  errors: readonly { field: string; message: string }[];
  warnings: readonly string[];
}

const join = (parts: readonly (string | undefined)[]) =>
  parts.filter(Boolean).join(" · ") || undefined;

/** One checked row as the errors list shows it: what it is, where it sits, what is wrong. */
export function historyCheckRow(
  kind: HistoryKind,
  row: HistoryRowInput,
  existsWarning: string,
): HistoryCheckRow {
  const warnings = row.exists ? [existsWarning] : [];
  if (kind === "sessions") {
    return {
      line: row.line,
      label: row.raw.title || row.raw.external_id || "",
      detail: join([row.raw.team, row.raw.start]),
      errors: row.errors,
      warnings,
    };
  }
  return {
    line: row.line,
    label: row.raw.athlete ?? "",
    detail: join([row.raw.external_id, row.raw.status]),
    errors: row.errors,
    warnings,
  };
}
