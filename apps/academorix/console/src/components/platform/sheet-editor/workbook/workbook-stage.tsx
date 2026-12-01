import { useEffect, useMemo } from "react";
import type { Dispatch } from "react";

import { useT } from "@/components/i18n/i18n";
import { useLatest } from "@/hooks/use-latest";

import { autoMap } from "#components/platform/import-csv";
import { uploadProblem, type ImportCheck } from "#components/platform/import-drawer-model";
import { importKeys } from "#components/platform/import-route-model";
import { errorSentence } from "#components/platform/notify";
import { MapStep } from "../import/map-step";
import { UploadStep } from "../import/upload-step";
import { useImportData, useImportFixes } from "../import/use-import-data";
import { ValidateStep } from "../import/validate-step";
import type { SheetId, SheetState, WorkbookAction } from "./workbook-model";
import { SHEET_META, sheetFields } from "./workbook-sheets";

/*
 * One sheet's view of the import steps. Each reads and writes only its own sheet of the workbook
 * (`dispatch` carries the sheet id); the words are the stand-alone importer's own.
 */

type Say = (key: string, params?: Record<string, unknown>) => string;

function useSheetFields(id: SheetId) {
  const t = useT();
  const meta = SHEET_META[id];
  return useMemo(() => sheetFields(meta, t as Say), [meta, t]);
}

interface StageProps {
  id: SheetId;
  sheet: SheetState;
  dispatch: Dispatch<WorkbookAction>;
}

export function SheetUpload({
  id,
  sheet,
  showErrors,
  dispatch,
}: StageProps & { showErrors: boolean }) {
  const t = useT() as Say;
  const meta = SHEET_META[id];
  const fields = useSheetFields(id);
  const data = useImportData(sheet.csv, fields, sheet.mapping);
  // A sheet left empty is left out of the workbook: only a sheet with text can be wrong.
  const problem =
    showErrors && sheet.csv.trim() ? uploadProblem(sheet.csv, data.parsed, meta.maxRows) : null;
  return (
    <UploadStep
      csv={sheet.csv}
      description={t(importKeys(meta.base).description)}
      fields={fields}
      fileName={sheet.fileName}
      maxRows={meta.maxRows}
      problem={problem}
      rowCount={data.rowCount}
      template={meta.template}
      onReset={() => dispatch({ type: "reset", sheet: id })}
      onText={(csv, fileName) => dispatch({ type: "text", sheet: id, csv, fileName })}
    />
  );
}

export function SheetMap({
  id,
  sheet,
  showErrors,
  dispatch,
}: StageProps & { showErrors: boolean }) {
  const fields = useSheetFields(id);
  const data = useImportData(sheet.csv, fields, sheet.mapping);
  return (
    <MapStep
      columnName={data.columnName}
      fields={fields}
      headers={data.headers}
      mapping={sheet.mapping}
      missing={data.missing}
      showErrors={showErrors}
      summary={data.summary}
      onMapping={(mapping) => dispatch({ type: "mapping", sheet: id, mapping })}
    />
  );
}

/** The automatic column match of a sheet's header row (the Upload step's Next). */
export const autoMapSheet = (id: SheetId, headers: readonly string[], t: Say) =>
  autoMap(headers, sheetFields(SHEET_META[id], t));

/**
 * One sheet of the round: runs its server dry run (once per change of the mapped file) and, when
 * it is the sheet on show, draws the Validate step. The check for a sheet that is not on show
 * still runs, so Next waits for the whole round.
 */
export function SheetValidate({
  id,
  sheet,
  active,
  dispatch,
  check,
}: StageProps & { active: boolean; check(id: SheetId, csv: string): Promise<ImportCheck> }) {
  const fields = useSheetFields(id);
  const data = useImportData(sheet.csv, fields, sheet.mapping);
  const checkRef = useLatest(check);
  const { fixes, runFix, fixCell } = useImportFixes(
    sheet.csv,
    data,
    sheet.mapping,
    sheet.report,
    (csv) => dispatch({ type: "text", sheet: id, csv, fileName: "" }),
  );
  const needsCheck = sheet.report === null && sheet.checkError === null;
  const { mapped } = data;
  useEffect(() => {
    if (!needsCheck) return undefined;
    let live = true;
    checkRef
      .current(id, mapped)
      .then((report) => live && dispatch({ type: "report", sheet: id, report }))
      .catch(
        (e: unknown) =>
          live && dispatch({ type: "checkError", sheet: id, message: errorSentence(e) }),
      );
    return () => {
      live = false;
    };
  }, [needsCheck, mapped, id, dispatch, checkRef]);

  if (!active) return null;
  return (
    <ValidateStep
      checkError={sheet.checkError}
      columnOf={data.columnOf}
      fieldLabel={data.fieldLabel}
      fixes={fixes}
      report={sheet.report}
      rowCount={data.rowCount}
      valueAt={data.valueAt}
      onApplyFix={runFix}
      onFix={fixCell}
    />
  );
}
