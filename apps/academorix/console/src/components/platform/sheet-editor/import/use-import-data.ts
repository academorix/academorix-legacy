import { parseCsv } from "@academorix/domain";
import { useMemo } from "react";

import { useT } from "@/components/i18n/i18n";

import {
  applyMapping,
  columnKeys,
  mappedLineRows,
  matchSummary,
  missingRequired,
  rowsToCsv,
  type ImportField,
  type ImportMapping,
} from "#components/platform/import-csv";
import type { ImportCheck } from "#components/platform/import-drawer-model";
import { applyFix, offeredFixes, type FixId, type OfferedFix } from "#components/platform/import-fixes";
import { notify } from "#components/platform/notify";

/*
 * What the import steps derive from a file and its mapping, and the quick fixes that rewrite it.
 * Shared by the drawer and by each sheet of the workbook; everything stays in memory.
 */

export function useImportData(csv: string, fields: readonly ImportField[], mapping: ImportMapping) {
  const t = useT();
  const parsed = useMemo(() => parseCsv(csv).map((r) => r.cells), [csv]);
  const headers = useMemo(() => parsed[0] ?? [], [parsed]);
  const mapped = useMemo(() => applyMapping(parsed, fields, mapping), [parsed, fields, mapping]);
  const missing = missingRequired(fields, mapping);
  const summary = useMemo(() => matchSummary(headers, fields, mapping), [headers, fields, mapping]);
  // The check reports lines of the mapped CSV; these lead back to the person's own rows.
  const lineRows = useMemo(
    () => mappedLineRows(parsed, fields, mapping),
    [parsed, fields, mapping],
  );
  const keys = useMemo(() => columnKeys(headers, fields, mapping), [headers, fields, mapping]);
  const columnName = (i: number) => headers[i] || t("console.import.columnN", { n: i + 1 });
  const fieldLabel = (field: string) =>
    fields.find((f) => f.key === field)?.label ?? field.replace(/[_.]/g, " ");
  const columnOf = (field: string) => {
    const at = mapping[field] ?? -1;
    return at >= 0 ? columnName(at) : undefined;
  };
  const valueAt = (line: number, field: string) => {
    const at = lineRows.get(line);
    const col = mapping[field] ?? -1;
    return at === undefined || col < 0 ? "" : (parsed[at]?.[col] ?? "");
  };
  return {
    parsed,
    headers,
    rowCount: Math.max(parsed.length - 1, 0),
    mapped,
    missing,
    summary,
    lineRows,
    keys,
    columnName,
    fieldLabel,
    columnOf,
    valueAt,
  };
}

export type ImportData = ReturnType<typeof useImportData>;

/** The fixes offered for a report, and the handlers that rewrite the file (the check then runs again). */
export function useImportFixes(
  csv: string,
  data: ImportData,
  mapping: ImportMapping,
  report: ImportCheck | null,
  setCsv: (csv: string) => void,
) {
  const t = useT();
  const { parsed, keys, lineRows } = data;
  const fixes = useMemo<OfferedFix[]>(() => {
    if (!report?.invalid) return [];
    const errorFields = new Set(
      report.rows.flatMap((r) => r.errors.map((e) => e.field ?? "")).filter(Boolean),
    );
    return offeredFixes(parsed, keys, errorFields, true);
  }, [report, parsed, keys]);
  const runFix = (id: FixId) => {
    const before = csv;
    const { rows, changed } = applyFix(id, parsed, keys);
    setCsv(rowsToCsv(rows));
    notify.success(t("console.import.fixed", { count: changed }), {
      undo: { label: t("console.import.undoA11y"), onUndo: () => setCsv(before) },
    });
  };
  const fixCell = (line: number, field: string, value: string) => {
    const col = mapping[field] ?? -1;
    const at = lineRows.get(line);
    if (col < 0 || at === undefined) return;
    const rows = parsed.map((r) => [...r]);
    rows[at]![col] = value;
    setCsv(rowsToCsv(rows));
  };
  return { fixes, runFix, fixCell };
}
