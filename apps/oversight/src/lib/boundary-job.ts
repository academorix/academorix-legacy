/*
 * What a boundary import job shows and allows, as pure functions (no React, no package runtime: types
 * only, so the node test runs this file as it is). `screens/settings-boundaries.tsx` reads the job of
 * `useBoundaryImport` and asks this file:
 *
 *   phase       reading (poll), failed (the file cannot be read), found (read; findings or none), applied, discarded
 *   findings    each finding as one row: its kind, the shapes (the rows of the file) and what it does to them
 *   gate        what is still missing before "Import" works (a name column, a projection the file did not state)
 *   count       how many shapes an import brings in, with and without the repair of crossing outlines
 *   refusal     a refused apply as the screen's own reaction (mark a field, reload the job, say it is already done)
 *
 * No finding names a person: a shape is a position in the file and, for a shared name, a place's name.
 */

export type JobStatus = "reading" | "ready" | "needs_you" | "failed" | "applied" | "discarded";

export type FindingKind =
  | "invalid_geometry"
  | "overlap"
  | "outside_jurisdiction"
  | "name_collision";

export interface FindingLike {
  kind: FindingKind;
  shapes: readonly number[];
  effect: "blocks" | "warns";
  fixable?: "repair";
  name?: string;
}

export interface JobLike {
  status: JobStatus;
  shapes: number;
  importable: { asIs: number; repaired: number };
  findings: readonly FindingLike[];
  projectionNeeded: boolean;
  options: { nameColumns: readonly string[] };
  failed?: "unsupported_format" | "file_unreadable";
  can: { apply: boolean; discard: boolean };
}

export type JobPhase = "reading" | "failed" | "found" | "applied" | "discarded";

export function jobPhase(job: Pick<JobLike, "status">): JobPhase {
  switch (job.status) {
    case "reading":
      return "reading";
    case "failed":
      return "failed";
    case "applied":
      return "applied";
    case "discarded":
      return "discarded";
    default:
      return "found";
  }
}

/** The polling flag of `useBoundaryImport`: the job is asked again only while the server is reading it. */
export const isReading = (job: Pick<JobLike, "status"> | null | undefined): boolean =>
  job === null || job === undefined || job.status === "reading";

/* ------------------------------------------------------------------------------- the findings */

/** How many shape numbers a finding lists before it says "and N more". */
export const SHAPES_SHOWN = 8;

export interface FindingRow {
  kind: FindingKind;
  effect: "blocks" | "warns";
  fixable: boolean;
  /** The first shapes, in order. */
  shown: readonly number[];
  /** How many more there are (0 when all are shown). */
  more: number;
  count: number;
  name?: string;
}

/** The findings as rows: blocking ones first, then in the order the server gave. */
export function findingRows(findings: readonly FindingLike[]): FindingRow[] {
  const rows = findings.map((f, order) => {
    const sorted = [...f.shapes].sort((a, b) => a - b);
    return {
      order,
      row: {
        kind: f.kind,
        effect: f.effect,
        fixable: f.fixable === "repair",
        shown: sorted.slice(0, SHAPES_SHOWN),
        more: Math.max(0, sorted.length - SHAPES_SHOWN),
        count: sorted.length,
        ...(f.name ? { name: f.name } : {}),
      } satisfies FindingRow,
    };
  });
  rows.sort(
    (a, b) =>
      Number(b.row.effect === "blocks") - Number(a.row.effect === "blocks") || a.order - b.order,
  );
  return rows.map((r) => r.row);
}

/** Whether any finding is one the repair switch can mend (an outline that crosses itself). */
export const hasRepairable = (findings: readonly FindingLike[]): boolean =>
  findings.some((f) => f.fixable === "repair");

/* ------------------------------------------------------------------------------------ the gate */

export type Missing = "name_column" | "projection";

/** What is still missing before the import can be applied; empty when it can. */
export function missingBeforeApply(
  job: Pick<JobLike, "projectionNeeded" | "options">,
  chosen: { nameColumn: string | null; projection: string | null },
): Missing[] {
  const out: Missing[] = [];
  if (!chosen.nameColumn || !job.options.nameColumns.includes(chosen.nameColumn))
    out.push("name_column");
  if (job.projectionNeeded && !chosen.projection) out.push("projection");
  return out;
}

/** Whether the "Import" button is offered as ready: the job is read, none failed, and it can be applied. */
export function canApplyNow(job: JobLike, importableCount: number): boolean {
  return jobPhase(job) === "found" && job.can.apply && importableCount > 0;
}

/** The shapes an import brings in: with the repair switched on, the repaired count. */
export function importCount(job: Pick<JobLike, "importable">, repair: boolean): number {
  return repair ? job.importable.repaired : job.importable.asIs;
}

/** The default of the first name column the file offers, or `null` when it has none. */
export const defaultNameColumn = (job: Pick<JobLike, "options">): string | null =>
  job.options.nameColumns[0] ?? null;

/* ----------------------------------------------------------------------------------- the refusals */

export type ApplyRefusal =
  | { kind: "stale" }
  | { kind: "projection" }
  | { kind: "name_column" }
  | { kind: "still_reading" }
  | { kind: "file_failed" }
  | { kind: "already_done"; as: "applied" | "discarded" }
  | { kind: "other" };

interface ErrorLike {
  code?: unknown;
  reason?: unknown;
  details?: unknown;
  kind?: unknown;
}

/** A refused apply, read by the error's shape. `null` for a cancelled call (nothing to say). */
export function applyRefusalOf(error: unknown): ApplyRefusal | null {
  if (typeof error !== "object" || error === null) return { kind: "other" };
  const e = error as ErrorLike;
  if (e.kind === "cancelled") return null;
  if (e.code === "aborted") return { kind: "stale" };
  if (e.code === "failed_precondition") {
    switch (e.reason) {
      case "projection_needed":
        return { kind: "projection" };
      case "still_reading":
        return { kind: "still_reading" };
      case "file_failed":
        return { kind: "file_failed" };
      case "already_applied":
        return { kind: "already_done", as: "applied" };
      case "already_discarded":
        return { kind: "already_done", as: "discarded" };
    }
  }
  if (e.code === "invalid_argument") {
    const fields = Array.isArray(e.details) ? (e.details as { field?: unknown }[]) : [];
    if (fields.some((d) => d.field === "nameColumn")) return { kind: "name_column" };
  }
  return { kind: "other" };
}
