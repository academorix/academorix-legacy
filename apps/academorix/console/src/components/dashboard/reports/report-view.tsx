import { EmptyState } from "@/components/platform/empty-state";
import { PageState } from "@/components/platform/page-states";
import type { ReportRun } from "@academorix/api";
import { useReport, useReportCatalog, useSavedReports } from "@academorix/api/react";
import {
  isReportKey,
  PERSON_DIMENSIONS,
  reportDefinition,
  type ReportColumn,
  type ReportFilters,
  type ReportKey,
  type ReportTable,
  type SavedReportId,
} from "@academorix/domain";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { KpiStrip, MetricKpi } from "../analytics";
import { PageShell } from "../layout";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import {
  PrintHeader,
  PrintStyles,
  ReportDataTable,
  ReportFilterFields,
  filterCount,
  useReportsCan,
  useReportText,
} from "./kit";
import { ArrearsPayers, ReportChart } from "./report-charts";
import { bucketIdByLabel, bucketKey, columnKey, mapColumn } from "./report-columns-model";
import { ReportPeriodFields } from "./report-filters";
import { defaultPeriod, isRangeReady } from "./report-filters-model";
import { ReportPageNav } from "./report-page-nav";
import { ReportViewActions } from "./report-view-actions";
import { ReportTooMuchData } from "./export-reason-dialog";
import { tooManyRowsOf } from "./export-reason-model";

/*
 * /reports/:key — one report: filters (scope, period or a custom range, sport, team), headline
 * figures, the chart with its text equivalent and table, save, schedule, print and CSV (both under
 * `reports.export`, the CSV audited). `?saved=srp_…` opens a saved report's filters. What the
 * person may do comes from the server's answer for this academy (the catalogue's `can`).
 * ACA-3228: a run past the server's 10,000-row stop shows "This would be N rows" (narrow the
 * filters, or group by team); a CSV whose rows name people asks why first (ExportButtons).
 * ACA-3966: rows that name people come from the server a page at a time (200); the pager steps with
 * the server's cursors, and a new report, filter or breakdown starts again at the first page.
 */

type Translate = ReturnType<typeof useT>;

/** The table with the words the screen owns (funnel steps, ageing buckets) in the UI language. */
function localisedTable(r: ReportRun, t: Translate): ReportTable {
  const d = r.data;
  if (d.key === "enrollment_funnel") {
    const steps = d.funnel.steps;
    return mapColumn(r.table, "step", (cell, i) => {
      const s = steps[i];
      return s ? t.dynamic(`console.enrollment.domain.leadStage.${s.id}`, s.label) : cell;
    });
  }
  if (d.key === "arrears") {
    const idOf = bucketIdByLabel(d.ageing.buckets);
    return mapColumn(r.table, "bucket", (cell) => {
      const id = typeof cell === "string" ? idOf(cell) : null;
      return id ? t.dynamic(bucketKey(id), String(cell)) : cell;
    });
  }
  return r.table;
}

export function ReportView() {
  const t = useT();
  const text = useReportText();
  const { key: raw } = useParams();
  const key = (raw && isReportKey(raw) ? raw : null) as ReportKey | null;
  const can = useReportsCan();
  const [params] = useSearchParams();
  const savedId = params.get("saved") as SavedReportId | null;
  const saved = useSavedReports(can.view && !!savedId);
  const savedReport = saved.data?.find((s) => s.id === savedId) ?? null;
  // Local edits win; until then a saved report's filters, else the report's default period.
  const [edited, setFilters] = useState<ReportFilters | null>(null);
  const filters: ReportFilters = edited ??
    savedReport?.filters ?? { period: defaultPeriod(key ?? "attendance") };
  // "Group by team" from the too-much-data state wins over a saved report's breakdown.
  const [groupOverride, setGroupOverride] = useState<string | null>(null);
  const groupBy = groupOverride ?? savedReport?.groupBy;

  const def = key ? reportDefinition(key) : null;
  const catalog = useReportCatalog(can.view);
  const allowed = !!def && can.view && can.loaded && (!def.financeSensitive || can.finance);
  // A custom range runs only with both days, in order; a saved report waits for its own filters.
  const ready = isRangeReady(filters);
  const waitingForSaved = !!savedId && saved.isPending && !edited;
  // ACA-3966: the page of person-naming rows, kept only for the run it was opened on.
  const runId = JSON.stringify([key, filters, groupBy ?? null]);
  const [pageAt, setPageAt] = useState<{ runId: string; cursor: string } | null>(null);
  const cursor = pageAt?.runId === runId ? pageAt.cursor : undefined;
  const q = useReport(
    { key: key ?? "attendance", filters, groupBy: groupBy as never, ...(cursor ? { cursor } : {}) },
    allowed && ready && !waitingForSaved,
  );

  if (!def)
    return (
      <PageShell title={t("console.ops.reports.view.report")} variant="list">
        <EmptyState
          title={t("console.ops.reports.view.noSuch")}
          why={t("console.ops.reports.view.noSuchWhy")}
          action={
            <Link className="text-link" to="/reports">
              {t("console.ops.reports.view.back")}
            </Link>
          }
        />
      </PageShell>
    );
  const title = text.title(def.key, def.title);
  if (can.view && !can.loaded)
    return (
      <PageShell title={title} variant="list">
        {catalog.isError ? (
          <ErrorNote error={catalog.error} onRetry={() => void catalog.refetch()} />
        ) : (
          <RowsSkeleton label={t("console.ops.reports.view.running")} rows={6} />
        )}
      </PageShell>
    );
  if (!allowed)
    return (
      <PageShell title={title} variant="list">
        <EmptyState
          title={t("console.ops.reports.view.noAccess")}
          why={
            def.financeSensitive
              ? t("console.ops.reports.view.financeOnly")
              : t("console.ops.reports.view.askOwner")
          }
        />
      </PageShell>
    );

  const r = ready ? q.data : undefined;
  const tooMuch = ready ? tooManyRowsOf(q.error) : null;
  const byPeople = def.key === "attendance" && PERSON_DIMENSIONS.some((d) => d === groupBy);
  const headerOf = (c: ReportColumn) => {
    const k = columnKey(def.key, c.key);
    return k ? t.dynamic(k, c.label) : c.label;
  };
  return (
    <PageShell
      actions={
        <ReportViewActions
          can={can}
          filters={filters}
          groupBy={groupBy}
          ready={ready}
          reportKey={def.key}
          savedReport={savedReport}
          run={
            r
              ? { rows: r.page?.total ?? r.table.rows.length, scope: r.scopeLabel, title }
              : undefined
          }
        />
      }
      description={text.description(def.key, def.description)}
      eyebrow={
        <Link className="type-small text-link underline-offset-4 hover:underline" to="/reports">
          {t("console.ops.reports.home.title")}
        </Link>
      }
      filterCount={filterCount(filters)}
      filters={
        <ReportFilterFields
          catalog={catalog.data}
          team={key !== "enrollment_funnel"}
          value={filters}
          onChange={setFilters}
        />
      }
      title={savedReport ? savedReport.name : title}
      variant="list"
    >
      <PrintStyles />
      <div className="report-print space-y-6">
        {r ? (
          <PrintHeader
            generatedAt={r.generatedAt}
            scope={r.scopeLabel}
            title={savedReport?.name ?? title}
          />
        ) : null}
        <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
          {def.key !== "arrears" ? (
            <ReportPeriodFields filters={filters} onChange={setFilters} />
          ) : (
            <p className="type-small text-muted">{t("console.ops.reports.view.arrearsToday")}</p>
          )}
          {r ? <p className="type-small text-muted">{r.scopeLabel}</p> : null}
        </div>

        {!ready ? (
          <EmptyState
            title={t("console.ops.reports.view.chooseDates")}
            why={t("console.ops.reports.view.chooseDatesWhy")}
          />
        ) : tooMuch ? (
          <ReportTooMuchData
            limit={tooMuch.limit}
            rows={tooMuch.rows}
            onGroupByTeam={byPeople ? () => setGroupOverride("team") : undefined}
          />
        ) : (
          <PageState
            error={q.error}
            isPending={!r}
            label={t("console.ops.reports.view.running")}
            onRetry={() => void q.refetch()}
            rows={8}
          >
            {r ? (
              <>
                <KpiStrip label={t("console.ops.reports.view.keyFigures")}>
                  {r.highlights.map((h) => (
                    <MetricKpi
                      key={h.label}
                      display={h.value}
                      label={h.label}
                      tone={h.tone}
                      value={null}
                    />
                  ))}
                </KpiStrip>
                <ReportChart
                  data={r.data}
                  headerOf={headerOf}
                  table={localisedTable(r, t)}
                  title={title}
                />
                {r.page ? (
                  <ReportPageNav
                    page={r.page}
                    pending={q.isFetching}
                    onCursor={(next) => setPageAt({ runId, cursor: next })}
                  />
                ) : null}
                {r.data.key === "arrears" ? (
                  <Panel
                    action={
                      <Link
                        className="type-small text-link underline-offset-4 hover:underline print:hidden"
                        to="/finance/invoices"
                      >
                        {t("console.ops.reports.view.chase")}
                      </Link>
                    }
                    title={t("console.ops.reports.view.whoOwes")}
                  >
                    {r.data.payers.length ? (
                      <ArrearsPayers data={r.data} />
                    ) : (
                      <EmptyState
                        illustration="pennant-win"
                        title={t("console.ops.reports.view.nothingOverdue")}
                        why={t("console.ops.reports.view.nothingOverdueWhy")}
                      />
                    )}
                  </Panel>
                ) : null}
                {r.data.key === "enrollment_funnel" && r.data.bySource.length ? (
                  <Panel title={t("console.ops.reports.view.bySource")}>
                    <ReportDataTable
                      caption={t("console.ops.reports.view.leadsBySource")}
                      table={{
                        currency: null,
                        columns: [
                          { key: "s", label: t("console.ops.reports.view.source"), kind: "text" },
                          { key: "l", label: t("console.ops.reports.view.leads"), kind: "number" },
                          {
                            key: "w",
                            label: t("console.ops.reports.view.enrolled"),
                            kind: "number",
                          },
                          {
                            key: "c",
                            label: t("console.ops.reports.view.conversion"),
                            kind: "percent",
                          },
                        ],
                        rows: r.data.bySource.map((s) => [
                          t.dynamic(`console.enrollment.domain.leadSource.${s.source}`, s.source),
                          s.leads,
                          s.won,
                          s.leads ? s.won / s.leads : null,
                        ]),
                      }}
                    />
                  </Panel>
                ) : null}
              </>
            ) : null}
          </PageState>
        )}
      </div>
    </PageShell>
  );
}
