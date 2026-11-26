/*
 * ImportRoute model: the pure parts of a CSV import route. Every import names its words under
 * one base key ("console.teams.import"); `importKeys` builds the keys from it, and `joinParts`
 * is the "a · b" detail line the report rows use.
 */

export interface ImportKeyOptions {
  /** The key of the "will skip" sentence when the import shares it with a sibling. */
  willSkip?: string;
}

export function importKeys(base: string, options: ImportKeyOptions = {}) {
  return {
    field: (column: string) => `${base}.field.${column}`,
    willCreate: `${base}.willCreate`,
    willSkip: options.willSkip ?? `${base}.willSkip`,
    imported: `${base}.imported`,
    confirmNote: `${base}.confirmNote`,
    description: `${base}.description`,
    next: `${base}.next`,
    title: `${base}.title`,
  };
}

/** The non-empty parts joined by `sep`; empty when none is left (callers add `|| undefined`). */
export function joinParts(parts: readonly (string | null | undefined)[], sep: string): string {
  return parts.filter(Boolean).join(sep);
}

/** The counts every dry-run report carries, copied from a server report. */
export function checkHead(r: {
  total: number;
  valid: number;
  invalid: number;
  fileErrors: readonly string[];
  ignoredColumns: readonly string[];
}) {
  const { total, valid, invalid, fileErrors, ignoredColumns } = r;
  return { total, valid, invalid, fileErrors, ignoredColumns };
}

/** The commit answer of an importer that lists the rows it created. */
export function createdCounts<F>(r: {
  created: readonly unknown[];
  invalid: number;
  failed?: F;
  jobId?: string | null;
  queued?: boolean;
}) {
  return {
    created: r.created.length,
    skipped: r.invalid,
    failed: r.failed,
    jobId: r.jobId,
    queued: r.queued,
  };
}
