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
