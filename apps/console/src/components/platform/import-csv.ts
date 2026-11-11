/* The pure half of the import drawer's Map step: header → field matching and the re-keyed CSV. */

export interface ImportField {
  key: string;
  label: string;
  required?: boolean;
}

/** field key → source column index, or -1 for "don't import". */
export type ImportMapping = Record<string, number>;

const norm = (h: string) =>
  h
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

// Kept dependency-free so scripts/import-mapping.test.mjs can load it under node:test.
export const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Match each field to the first column whose header equals its key or label. */
export function autoMap(headers: readonly string[], fields: readonly ImportField[]): ImportMapping {
  const used = new Set<number>();
  const out: ImportMapping = {};
  for (const f of fields) {
    const i = headers.findIndex(
      (h, at) => !used.has(at) && [norm(f.key), norm(f.label)].includes(norm(h)),
    );
    out[f.key] = i;
    if (i >= 0) used.add(i);
  }
  return out;
}

export const missingRequired = (fields: readonly ImportField[], m: ImportMapping) =>
  fields.filter((f) => f.required && (m[f.key] ?? -1) < 0);

/** The file re-keyed to the importer's own header names, unmapped columns dropped. */
export function applyMapping(
  rows: readonly (readonly string[])[],
  fields: readonly ImportField[],
  mapping: ImportMapping,
): string {
  const mapped = fields.filter((f) => (mapping[f.key] ?? -1) >= 0);
  const [, ...body] = rows;
  return [
    mapped.map((f) => f.key).join(","),
    ...body.map((r) => mapped.map((f) => csvCell(r[mapping[f.key]!] ?? "")).join(",")),
  ].join("\r\n");
}

export interface MatchSummary {
  /** Fields whose column is the automatic match. */
  auto: readonly ImportField[];
  /** Fields with no column at all. */
  unmatched: readonly ImportField[];
  /** Fields the person pointed at a column other than the automatic one. */
  manual: readonly ImportField[];
  /** Header indexes in the file that no field uses (they are ignored). */
  unusedColumns: readonly number[];
}

/** Which columns the automatic match found, which fields it could not match, and what is left over. */
export function matchSummary(
  headers: readonly string[],
  fields: readonly ImportField[],
  mapping: ImportMapping,
): MatchSummary {
  const automatic = autoMap(headers, fields);
  const used = new Set<number>();
  const auto: ImportField[] = [];
  const manual: ImportField[] = [];
  const unmatched: ImportField[] = [];
  for (const f of fields) {
    const at = mapping[f.key] ?? -1;
    if (at < 0) {
      unmatched.push(f);
      continue;
    }
    used.add(at);
    (at === automatic[f.key] ? auto : manual).push(f);
  }
  return {
    auto,
    manual,
    unmatched,
    unusedColumns: headers.map((_, i) => i).filter((i) => !used.has(i)),
  };
}

/** True when the mapping is exactly what the automatic match would give. */
export function isAutoMapping(
  headers: readonly string[],
  fields: readonly ImportField[],
  mapping: ImportMapping,
): boolean {
  const automatic = autoMap(headers, fields);
  return fields.every((f) => (mapping[f.key] ?? -1) === automatic[f.key]);
}
