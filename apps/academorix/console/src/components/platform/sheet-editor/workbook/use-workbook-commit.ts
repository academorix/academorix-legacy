import { parseCsv } from "@academorix/domain";
import { useCallback, type Dispatch } from "react";

import { useT } from "@/components/i18n/i18n";

import { applyMapping } from "#components/platform/import-csv";
import { openJobs } from "#components/platform/events";
import { notify } from "#components/platform/notify";
import {
  sheetKey,
  workbookReducer,
  type SheetId,
  type WorkbookAction,
  type WorkbookState,
} from "./workbook-model";
import { SHEET_META, sheetFields, sheetImported, type SheetWriter } from "./workbook-sheets";

type Say = (key: string, params?: Record<string, unknown>) => string;

/**
 * Imports the sheets of one round, one after the other. Each goes in under its own key (the
 * workbook's key and the sheet), so pressing Import again after a failure sends only what is left:
 * a sheet already imported is not in the round any more, and a retried one carries its key. A
 * failure is shown with `notify.apiError` and stops the round. Answers with the state as it stood
 * when it stopped (the caller reads what is left from it) and whether every sheet went in.
 */
export function useWorkbookCommit(
  writers: Record<SheetId, SheetWriter>,
  workbookKey: string,
  dispatch: Dispatch<WorkbookAction>,
) {
  const t = useT() as Say;
  return useCallback(
    async (state: WorkbookState, ids: readonly SheetId[]) => {
      let now = state;
      for (const id of ids) {
        const meta = SHEET_META[id];
        const sheet = now[id];
        const csv = applyMapping(
          parseCsv(sheet.csv).map((r) => r.cells),
          sheetFields(meta, t),
          sheet.mapping,
        );
        try {
          const result = await writers[id].commit(csv, sheetKey(workbookKey, id));
          const action: WorkbookAction = { type: "committed", sheet: id, result };
          dispatch(action);
          now = workbookReducer(now, action);
          if (result.queued)
            notify.info(t("console.import.queuedToast"), {
              action: { label: t("console.jobs.openJobs"), onPress: () => openJobs(result.jobId) },
            });
          else notify.success(sheetImported(meta, t, result.created));
        } catch (e) {
          notify.apiError(e);
          return { ok: false, state: now };
        }
      }
      return { ok: true, state: now };
    },
    [writers, workbookKey, dispatch, t],
  );
}
