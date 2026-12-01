import {
  ArrowDownToLine,
  CircleCheck,
  CircleExclamation,
  Copy,
  TriangleExclamation,
  Wrench,
} from "@gravity-ui/icons";
import { Button, ProgressBar, Skeleton } from "@heroui/react";
import { useId, useMemo, useState } from "react";

import { downloadCsv } from "@/components/dashboard/crud/csv";
import { useT } from "@/components/i18n/i18n";

import type { ImportCheck, ImportRowReport } from "#components/platform/import-drawer-model";
import { orderRows } from "#components/platform/import-drawer-model";
import {
  errorFileCsv,
  errorFileRows,
  errorsToText,
  groupErrors,
  lineRanges,
  type ErrorGroup,
} from "#components/platform/import-errors";
import type { FixId, OfferedFix } from "#components/platform/import-fixes";
import { notify } from "#components/platform/notify";
import { Notice } from "#components/platform/notice";
import { SummaryTable } from "#components/platform/summary-table";

/*
 * The Validate step of an import: the server's dry run as figures, the problems grouped by what is
 * wrong, quick fixes, and the rows — the ones to fix first; "Show all" adds the ready ones. The
 * error list and the error file hold the person's own rows only: built here, never logged or sent.
 */

export interface ValidateStepProps {
  report: ImportCheck | null;
  /** Data rows in the file, for the progress line while the check runs. */
  rowCount: number;
  checkError: string | null;
  /** The importer's own name for a field ("Date of birth"). */
  fieldLabel(key: string): string;
  /** The person's column the field reads from, if any. */
  columnOf(key: string): string | undefined;
  /** The person's value the check saw at a file line, for the error file. */
  valueAt(line: number, key: string): string;
  fixes: readonly OfferedFix[];
  onApplyFix(id: FixId): void;
  onFix(line: number, field: string, value: string): void;
}

export function ValidateStep({
  report,
  checkError,
  fieldLabel,
  columnOf,
  valueAt,
  fixes,
  rowCount,
  onApplyFix,
  onFix,
}: ValidateStepProps) {
  const t = useT();
  const [showAll, setShowAll] = useState(false);
  // Several sheets can be on the page at once: section ids are made, never fixed.
  const problemsId = useId();
  const rowsId = useId();
  const { all, problems } = useMemo(() => orderRows(report?.rows ?? []), [report]);
  const groups = useMemo(() => groupErrors(report?.rows ?? []), [report]);
  const what = (field: string | undefined, message: string) =>
    field ? t("console.import.inField", { field: fieldLabel(field), message }) : message;

  const copyErrors = async () => {
    const text = errorsToText(groups, (g, lines) =>
      t("console.import.copyLine", {
        rows: t("console.import.groupCount", { count: g.count }),
        what: what(g.field, g.message),
        lines,
      }),
    );
    try {
      await navigator.clipboard.writeText(text);
      notify.success(t("console.import.copied"));
    } catch {
      notify.danger(t("console.import.copyFailed"));
    }
  };
  const downloadErrors = () => {
    const fileRows = errorFileRows(report?.rows ?? [], valueAt).map((r) => ({
      ...r,
      column: r.column ? (columnOf(r.column) ?? fieldLabel(r.column)) : "",
    }));
    downloadCsv(
      "import-errors",
      errorFileCsv(fileRows, [
        t("console.import.errorFile.row"),
        t("console.import.errorFile.column"),
        t("console.import.errorFile.value"),
        t("console.import.errorFile.problem"),
      ]),
    );
  };

  if (checkError)
    return (
      <p className="type-small text-danger" role="alert">
        {checkError}
      </p>
    );
  // T2: the dry run can take a while on a long file — progress and the shape of what is coming.
  if (!report)
    return (
      <div aria-busy="true" className="space-y-4" role="status">
        <ProgressBar isIndeterminate aria-label={t("console.import.checking")}>
          <div className="type-small mb-1.5 text-muted">
            {t("console.import.checkingRows", { count: rowCount })}
          </div>
          <ProgressBar.Track>
            <ProgressBar.Fill />
          </ProgressBar.Track>
        </ProgressBar>
        <div aria-hidden className="grid grid-cols-3 gap-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
        <div aria-hidden className="space-y-3 rounded-surface border border-separator p-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-3 w-1/3" />
              <Skeleton className="h-3 w-2/3" />
            </div>
          ))}
        </div>
      </div>
    );

  const shown = showAll ? all : problems;
  const readyCount = all.length - problems.length;
  return (
    <div className="space-y-4">
      {report.fileErrors.length ? (
        <p className="type-small text-danger" role="alert">
          {report.fileErrors.join(" ")}
        </p>
      ) : (
        <dl className="grid grid-cols-3 gap-3">
          {[
            [t("console.import.rows"), report.total],
            [t("console.import.ready"), report.valid],
            [t("console.import.withErrors"), report.invalid],
          ].map(([label, n]) => (
            <div key={label} className="rounded-surface border border-separator bg-surface p-3">
              <dt className="type-label text-muted">{label}</dt>
              <dd className="type-data type-body-lg">{n}</dd>
            </div>
          ))}
        </dl>
      )}
      {report.ignoredColumns.length ? (
        <Notice kind="info">
          {t("console.import.ignoredColumns", { columns: report.ignoredColumns.join(", ") })}
        </Notice>
      ) : null}
      {fixes.length ? (
        <Notice icon={Wrench} kind="tip" title={t("console.import.fixes.title")}>
          <p>{t("console.import.fixes.hint")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {fixes.map((f) => (
              <Button key={f.id} size="sm" variant="secondary" onPress={() => onApplyFix(f.id)}>
                {t(`console.import.fix.${f.id}`, { count: f.changed })}
              </Button>
            ))}
          </div>
        </Notice>
      ) : null}
      {groups.length ? (
        <section aria-labelledby={problemsId} className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="type-label text-muted" id={problemsId}>
              {t("console.import.problems")}
            </h3>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" onPress={() => void copyErrors()}>
                <Copy aria-hidden className="size-4" />
                {t("console.import.copyErrors")}
              </Button>
              <Button size="sm" variant="ghost" onPress={downloadErrors}>
                <ArrowDownToLine aria-hidden className="size-4" />
                {t("console.import.downloadErrors")}
              </Button>
            </div>
          </div>
          <SummaryTable<ErrorGroup>
            caption={t("console.import.problemsTable")}
            columns={[
              {
                id: "what",
                header: t("console.import.problem"),
                cell: (g) => (
                  <span className="flex items-start gap-1.5">
                    <CircleExclamation aria-hidden className="mt-1 size-3.5 shrink-0 text-danger" />
                    <span>{what(g.field, g.message)}</span>
                  </span>
                ),
              },
              {
                id: "rows",
                header: t("console.import.rows"),
                align: "end",
                cell: (g) => t("console.import.groupCount", { count: g.count }),
              },
              {
                id: "lines",
                header: t("console.import.groupWhere"),
                cell: (g) => {
                  const column = g.field ? columnOf(g.field) : undefined;
                  return (
                    <span className="type-small text-muted">
                      {t("console.import.groupLines", { lines: lineRanges(g.lines) })}
                      {column ? ` · ${t("console.import.yourColumn", { column })}` : ""}
                    </span>
                  );
                },
              },
            ]}
            getRowId={(g) => `${g.field ?? ""}:${g.message}`}
            minWidth={480}
            rows={groups}
          />
        </section>
      ) : null}
      <section aria-labelledby={rowsId} className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="type-label text-muted" id={rowsId}>
            {t("console.import.resultsLabel")}
          </h3>
          {readyCount > 0 || showAll ? (
            <Button size="sm" variant="ghost" onPress={() => setShowAll((v) => !v)}>
              {showAll
                ? t("console.import.showProblems")
                : t("console.import.showAll", { count: all.length })}
            </Button>
          ) : null}
        </div>
        {shown.length ? (
          <SummaryTable<ImportRowReport>
            caption={t("console.import.rowsTable")}
            columns={[
              {
                id: "row",
                header: t("console.import.rowHeader"),
                cell: (row) => (
                  <span>
                    <span className="font-medium">{row.label || "—"}</span>
                    <span className="type-small block text-muted">
                      {t("console.import.line", { n: row.line })}
                      {row.detail ? ` · ${row.detail}` : ""}
                    </span>
                  </span>
                ),
              },
              {
                id: "result",
                header: t("console.import.result"),
                cell: (row) => <RowResult fieldLabel={fieldLabel} row={row} onFix={onFix} />,
              },
            ]}
            getRowId={(row) => String(row.line)}
            minWidth={480}
            rows={shown}
          />
        ) : (
          <p className="type-small flex items-center gap-1.5 text-success">
            <CircleCheck aria-hidden className="size-3.5" />
            {t("console.import.nothingToFix")}
          </p>
        )}
      </section>
      <p className="type-small text-muted">{t("console.import.fixHint")}</p>
    </div>
  );
}

/** One row's result: Ready, or its errors (each with a named fix button) and warnings. */
function RowResult({
  row,
  fieldLabel,
  onFix,
}: {
  row: ImportRowReport;
  fieldLabel(key: string): string;
  onFix(line: number, field: string, value: string): void;
}) {
  const t = useT();
  return (
    <div className="space-y-1">
      {row.errors.length ? null : (
        <span className="type-small inline-flex items-center gap-1 text-success">
          <CircleCheck aria-hidden className="size-3.5" />
          {t("console.import.ready")}
        </span>
      )}
      {row.errors.length ? (
        <ul className="type-small space-y-0.5 text-danger">
          {row.errors.map((e, i) => (
            <li key={i} className="flex items-start gap-1">
              <CircleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              <span>
                <span className="sr-only">{t("console.import.errorPrefix")}</span>
                {e.field
                  ? t("console.import.inField", { field: fieldLabel(e.field), message: e.message })
                  : e.message}
                {e.fix ? (
                  <Button
                    aria-label={t("console.import.fixNamed", {
                      fix: e.fix.label,
                      n: row.line,
                      field: fieldLabel(e.fix.field),
                    })}
                    className="ms-2"
                    size="sm"
                    variant="secondary"
                    onPress={() => onFix(row.line, e.fix!.field, e.fix!.value)}
                  >
                    {e.fix.label}
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {row.warnings.length ? (
        <ul className="type-small space-y-0.5 text-warning-text">
          {row.warnings.map((w, i) => (
            <li key={i} className="flex items-start gap-1">
              <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              <span>{t("console.import.warning", { message: w })}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
