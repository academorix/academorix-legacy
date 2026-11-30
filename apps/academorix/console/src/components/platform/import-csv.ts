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

// Kept dependency-free so scripts/__tests__/import-mapping.test.mjs can load it under node:test.
export const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

const DELIMITERS = [",", ";", "\t"] as const;

/**
 * The cells of `text` split on `delimiter`, quotes honoured. Blank lines are dropped unless
 * `keepBlank` (a pasted spreadsheet block keeps them: they are rows of empty cells).
 */
export function splitDelimited(text: string, delimiter: string, keepBlank = false): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    cell = "";
    if (keepBlank || row.length > 1 || row[0]!.trim() !== "") rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === delimiter) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else cell += c;
  }
  if (cell !== "" || row.length) endRow();
  return rows;
}

/** The delimiter the header line uses (outside quotes); a comma when it is a tie or there is none. */
function detectDelimiter(text: string): string {
  const counts = new Map<string, number>(DELIMITERS.map((d) => [d, 0]));
  let quoted = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === "\n" || c === "\r")) break;
    else if (!quoted && counts.has(c)) counts.set(c, counts.get(c)! + 1);
  }
  return DELIMITERS.reduce((best, d) => (counts.get(d)! > counts.get(best)! ? d : best), ",");
}

/**
 * What a person drops or pastes as comma CSV: an Excel range is tab-separated and many regional
 * exports are semicolon-separated, so the header line decides the delimiter and the text is rewritten
 * as comma CSV (quoted where needed). A BOM is dropped; a comma file is returned as it is.
 */
export function normaliseDelimited(text: string): string {
  const clean = text.replace(/^\uFEFF/, "");
  const delimiter = detectDelimiter(clean);
  if (delimiter === ",") return clean;
  return rowsToCsv(splitDelimited(clean, delimiter));
}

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

/**
 * Which row of `rows` (the parsed file, header at 0) each line of the `applyMapping` output starts
 * on. The check reports file lines of the mapped CSV; a quoted cell with a line break makes a row
 * span several lines, so the line is not simply the row index plus one.
 */
export function mappedLineRows(
  rows: readonly (readonly string[])[],
  fields: readonly ImportField[],
  mapping: ImportMapping,
): Map<number, number> {
  const cols = fields.map((f) => mapping[f.key] ?? -1).filter((i) => i >= 0);
  const out = new Map<number, number>();
  let line = 2;
  for (let at = 1; at < rows.length; at++) {
    out.set(line, at);
    const breaks = cols.reduce((n, c) => n + (rows[at]![c] ?? "").split("\n").length - 1, 0);
    line += 1 + breaks;
  }
  return out;
}

/** The parsed rows back to CSV text (after a fix changed some cells). */
export const rowsToCsv = (rows: readonly (readonly string[])[]) =>
  rows.map((r) => r.map(csvCell).join(",")).join("\r\n");

/** For each column of the file, the field it is matched to, or "" when it is not imported. */
export function columnKeys(
  headers: readonly string[],
  fields: readonly ImportField[],
  mapping: ImportMapping,
): string[] {
  return headers.map((_, i) => fields.find((f) => mapping[f.key] === i)?.key ?? "");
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
