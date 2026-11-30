import {
  formatTestValue,
  normTable as codedNormTable,
  parseTestValue,
  validateNormRows,
  type NormRow,
  type PerformanceTestDef,
  type PerformanceTestKey,
} from "@academorix/domain";

/** The five percentile anchors an academy edits per age and gender. */
export const NORM_ANCHORS = ["p10", "p25", "p50", "p75", "p90"] as const;
export type NormAnchor = (typeof NORM_ANCHORS)[number];

/** `${gender}:${age}:${anchor}` → what the admin typed. */
export type NormDraft = Record<string, string>;

export const draftKey = (gender: string, age: number, anchor: NormAnchor) =>
  `${gender}:${age}:${anchor}`;

/** The value as typed in a cell: swim times as m:ss.hh, the rest as a bare number. */
export const normCellText = (test: PerformanceTestDef, v: number) =>
  test.format === "swim_time" ? formatTestValue(test, v) : v.toFixed(test.decimals);

/** Prefills the editor from the table the academy sees now. */
export function draftFromRows(test: PerformanceTestDef, rows: readonly NormRow[]): NormDraft {
  const d: NormDraft = {};
  for (const r of rows)
    for (const a of NORM_ANCHORS) d[draftKey(r.gender, r.age, a)] = normCellText(test, r[a]);
  return d;
}

/**
 * The rows to save: every edited row that differs from the coded norms (so an untouched table
 * saves as a reset), or the first problem. `bad` names the cells that don't parse.
 */
export function rowsFromDraft(
  testKey: PerformanceTestKey,
  test: PerformanceTestDef,
  draft: NormDraft,
): { rows: NormRow[]; bad: string[]; error: string | null } {
  const bad: string[] = [];
  const rows: NormRow[] = [];
  for (const coded of codedNormTable(testKey)) {
    const row: NormRow = { ...coded };
    for (const a of NORM_ANCHORS) {
      const k = draftKey(coded.gender, coded.age, a);
      const v = parseTestValue(test, draft[k] ?? "");
      if (v === null) bad.push(k);
      else row[a] = v;
    }
    if (NORM_ANCHORS.some((a) => row[a] !== coded[a])) rows.push(row);
  }
  if (bad.length) return { rows, bad, error: null };
  return { rows, bad, error: validateNormRows(testKey, rows) };
}
