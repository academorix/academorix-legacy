import { parseCsv } from "@academorix/domain";

import { useT } from "@/components/i18n/i18n";

import { AttentionChip, LifecycleChip } from "#components/platform/status";
import { SummaryTable } from "#components/platform/summary-table";
import {
  sheetPhase,
  waitingFor,
  type SheetId,
  type SheetPhase,
  type WorkbookState,
} from "./workbook-model";
import { SHEET_META, sheetImported } from "./workbook-sheets";

/*
 * The workbook's tables: one row per sheet with its counts and a status chip (icon and word), on
 * Validate and Confirm; and the outcome per sheet on Complete.
 */

type Say = (key: string, params?: Record<string, unknown>) => string;

export const useSheetName = () => {
  const t = useT() as Say;
  return (id: SheetId) => t(`console.import.workbook.sheet.${id}`);
};

/** A sheet's state as a chip: never colour alone. */
export function SheetStatusChip({ phase, waits }: { phase: SheetPhase; waits?: string }) {
  const t = useT() as Say;
  const label = t(`console.import.workbook.status.${phase}`, { sheet: waits ?? "" });
  switch (phase) {
    case "waiting":
      return <LifecycleChip label={label} status="pending" />;
    case "checking":
    case "running":
      return <LifecycleChip label={label} status="processing" />;
    case "ready":
      return <LifecycleChip label={label} status="active" />;
    case "fix":
      return <AttentionChip label={label} status="action_required" />;
    case "imported":
      return <LifecycleChip label={label} status="published" />;
    case "failed":
      return <LifecycleChip label={label} status="failed" />;
    case "skipped":
      return <LifecycleChip label={label} status="archived" />;
    case "empty":
      return <LifecycleChip label={label} status="draft" />;
  }
}

const dataRows = (csv: string) => Math.max(parseCsv(csv).length - 1, 0);

/** Sheet, rows, ready, with errors, status: for the sheets in `ids`. */
export function SheetsSummary({
  state,
  ids,
  caption,
}: {
  state: WorkbookState;
  ids: readonly SheetId[];
  caption: string;
}) {
  const t = useT();
  const name = useSheetName();
  const count = (n: number | undefined) => (n === undefined ? "—" : n);
  return (
    <SummaryTable<SheetId>
      caption={caption}
      columns={[
        {
          id: "sheet",
          header: t("console.import.workbook.sheetHeader"),
          cell: (id) => <span className="font-medium">{name(id)}</span>,
        },
        {
          id: "rows",
          header: t("console.import.rows"),
          align: "end",
          cell: (id) => state[id].report?.total ?? dataRows(state[id].csv),
        },
        {
          id: "ready",
          header: t("console.import.ready"),
          align: "end",
          cell: (id) => count(state[id].report?.valid),
        },
        {
          id: "errors",
          header: t("console.import.withErrors"),
          align: "end",
          cell: (id) => count(state[id].report?.invalid),
        },
        {
          id: "status",
          header: t("console.import.workbook.statusHeader"),
          cell: (id) => {
            const waits = waitingFor(state, id);
            return (
              <SheetStatusChip
                phase={sheetPhase(state, id)}
                waits={waits ? name(waits) : undefined}
              />
            );
          },
        },
      ]}
      getRowId={(id) => id}
      minWidth={480}
      rows={ids}
    />
  );
}

/** Per sheet on Complete: what was created, what was not, and where the sheet ended. */
export function CompleteSummary({
  state,
  ids,
  caption,
}: {
  state: WorkbookState;
  ids: readonly SheetId[];
  caption: string;
}) {
  const t = useT() as Say;
  const name = useSheetName();
  return (
    <SummaryTable<SheetId>
      caption={caption}
      columns={[
        {
          id: "sheet",
          header: t("console.import.workbook.sheetHeader"),
          cell: (id) => <span className="font-medium">{name(id)}</span>,
        },
        {
          id: "result",
          header: t("console.import.result"),
          cell: (id) =>
            state[id].status === "running"
              ? "—"
              : sheetImported(SHEET_META[id], t, state[id].result?.created ?? 0),
        },
        {
          id: "notImported",
          header: t("console.import.workbook.notImportedHeader"),
          align: "end",
          cell: (id) => (state[id].result?.skipped ?? 0) + (state[id].result?.failed?.length ?? 0),
        },
        {
          id: "status",
          header: t("console.import.workbook.statusHeader"),
          cell: (id) => <SheetStatusChip phase={sheetPhase(state, id)} />,
        },
      ]}
      getRowId={(id) => id}
      minWidth={480}
      rows={ids}
    />
  );
}

/** The rows a sheet could not create, and the ones created whose invite or notice did not go out. */
export function ResultLists({ state, ids }: { state: WorkbookState; ids: readonly SheetId[] }) {
  const t = useT();
  const name = useSheetName();
  return (
    <>
      {ids.map((id) => {
        const r = state[id].result;
        if (!r?.failed?.length && !r?.incomplete?.length) return null;
        return (
          <div key={id} className="space-y-2">
            <h3 className="type-label text-muted">{name(id)}</h3>
            {r.failed?.length ? (
              <div className="space-y-1" role="alert">
                <p className="type-small font-semibold text-danger">
                  {t("console.import.failedRows", { count: r.failed.length })}
                </p>
                <ul className="type-small list-disc space-y-0.5 ps-5 text-muted">
                  {r.failed.map((f) => (
                    <li key={f.line}>
                      {t("console.import.failedRow", { n: f.line, reason: f.reason })}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {r.incomplete?.length ? (
              <div className="space-y-1" role="status">
                <p className="type-small font-semibold text-warning-text">
                  {t("console.import.incompleteRows", { count: r.incomplete.length })}
                </p>
                <ul className="type-small list-disc space-y-0.5 ps-5 text-muted">
                  {r.incomplete.map((f) => (
                    <li key={f.line}>
                      {t("console.import.failedRow", { n: f.line, reason: f.reason })}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        );
      })}
    </>
  );
}
