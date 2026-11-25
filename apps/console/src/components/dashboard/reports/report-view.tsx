import { PageState } from "@/components/platform/page-states";
import { InlineDisclosure } from "@/components/platform/disclosure-section";
import { EmptyState } from "@/components/platform/empty-state";
import { useReport, useReportCatalog, useSaveReport, useSavedReports } from "@academorix/api/react";
import {
  isReportKey,
  reportDefinition,
  type ReportFilters,
  type ReportKey,
  type SavedReportId,
} from "@academorix/domain";
import { Bookmark, Clock } from "@gravity-ui/icons";
import { Button, Checkbox, Input, Label, Popover, TextField } from "@heroui/react";
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { useT } from "@/lib/i18n";
import { useAcademyDefaults } from "@/lib/use-academy-defaults";

import { KpiStrip, MetricKpi } from "../analytics";
import { ModuleChip, runWithToast } from "../crud";
import { PageShell } from "../layout";
import { Panel } from "../ui";
import {
  ExportButtons,
  PeriodSelect,
  PrintHeader,
  PrintStyles,
  ReportDataTable,
  ReportFilterFields,
  filterCount,
  useReportsCan,
  useReportText,
} from "./kit";
import { ArrearsPayers, ReportChart } from "./report-charts";

/*
 * /reports/:key — one report: filters (scope, period, sport, team), headline figures, the
 * chart with its table, CSV export (audited), print-to-PDF, save, and schedule by email.
 * `?saved=srp_…` opens a saved report's filters.
 */

export function ReportView() {
  const t = useT();
  const text = useReportText();
  const { key: raw } = useParams();
  const key = (raw && isReportKey(raw) ? raw : null) as ReportKey | null;
  const can = useReportsCan();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const savedId = params.get("saved") as SavedReportId | null;
  const saved = useSavedReports(can.view && !!savedId);
  const savedReport = saved.data?.find((s) => s.id === savedId) ?? null;
  // Local edits win; until then a saved report's filters, else the report's default period.
  const [edited, setFilters] = useState<ReportFilters | null>(null);
  const filters: ReportFilters = edited ??
    savedReport?.filters ?? { period: key === "revenue" || key === "retention" ? "6m" : "4w" };
  const groupBy = savedReport?.groupBy;

  const def = key ? reportDefinition(key) : null;
  const allowed = !!def && can.view && (!def.financeSensitive || can.finance);
  const catalog = useReportCatalog(can.view);
  const academy = useAcademyDefaults();
  const q = useReport({ key: key ?? "attendance", filters, groupBy: groupBy as never }, allowed);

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
  if (!allowed)
    return (
      <PageShell title={text.title(def.key, def.title)} variant="list">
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

  const r = q.data;
  const currency = catalog.data?.currency ?? academy.currency;
  return (
    <PageShell
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <ModuleChip module={key === "attendance" ? "M5" : "M11"} status="live" />
          <SaveButton
            filters={filters}
            groupBy={groupBy}
            reportKey={key!}
            savedName={savedReport?.name}
          />
          {can.export ? (
            <Button
              size="sm"
              variant="secondary"
              onPress={() =>
                void navigate(`/reports/schedules/new${savedId ? `?saved=${savedId}` : ""}`)
              }
            >
              <Clock aria-hidden className="size-4" />
              {t("console.ops.reports.view.schedule")}
            </Button>
          ) : null}
          <ExportButtons
            canExport={can.export}
            input={{ key: key!, filters, groupBy: groupBy as never }}
          />
        </div>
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
      title={savedReport ? savedReport.name : text.title(def.key, def.title)}
      variant="list"
    >
      <PrintStyles />
      <div className="report-print space-y-6">
        {r ? (
          <PrintHeader
            generatedAt={r.generatedAt}
            scope={r.scopeLabel}
            title={savedReport?.name ?? r.title}
          />
        ) : null}
        <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
          {key !== "arrears" ? (
            <PeriodSelect
              value={filters.period}
              onChange={(period) => setFilters({ ...filters, period })}
            />
          ) : (
            <p className="type-small text-muted">{t("console.ops.reports.view.arrearsToday")}</p>
          )}
          {r ? <p className="type-small text-muted">{r.scopeLabel}</p> : null}
        </div>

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
              <Panel title={r.title}>
                <ReportChart currency={currency} data={r.data} />
                <InlineDisclosure
                  className="mt-4 type-small"
                  defaultExpanded={r.data.key === "enrollment_funnel"}
                  label={t("console.ops.reports.showAsTable")}
                  triggerClassName="text-muted print:hidden"
                >
                  <div className="mt-2">
                    <ReportDataTable caption={r.title} table={r.table} />
                  </div>
                </InlineDisclosure>
              </Panel>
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
                        { key: "w", label: t("console.ops.reports.view.enrolled"), kind: "number" },
                        {
                          key: "c",
                          label: t("console.ops.reports.view.conversion"),
                          kind: "percent",
                        },
                      ],
                      rows: r.data.bySource.map((s) => [
                        s.source.replace(/_/g, " "),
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
      </div>
    </PageShell>
  );
}

function SaveButton({
  reportKey,
  filters,
  groupBy,
  savedName,
}: {
  reportKey: ReportKey;
  filters: ReportFilters;
  groupBy?: string;
  savedName?: string;
}) {
  const t = useT();
  const save = useSaveReport();
  const [name, setName] = useState(savedName ?? "");
  const [shared, setShared] = useState(true);
  const [open, setOpen] = useState(false);
  return (
    <Popover isOpen={open} onOpenChange={setOpen}>
      <Button size="sm" variant="secondary">
        <Bookmark aria-hidden className="size-4" />
        {t("console.ops.reports.view.save")}
      </Button>
      <Popover.Content className="w-80" placement="bottom end">
        <Popover.Dialog aria-label={t("console.ops.reports.view.saveReport")}>
          <form
            className="grid gap-3 p-1"
            onSubmit={(e) => {
              e.preventDefault();
              void runWithToast(
                () =>
                  save.mutateAsync({
                    name,
                    key: reportKey,
                    filters,
                    groupBy: groupBy as never,
                    shared,
                  }),
                t("console.ops.reports.view.saved"),
              ).then((ok) => ok && setOpen(false));
            }}
          >
            <TextField isRequired value={name} onChange={setName}>
              <Label>{t("console.ops.reports.view.name")}</Label>
              <Input placeholder={t("console.ops.reports.view.namePlaceholder")} />
            </TextField>
            <Checkbox isSelected={shared} onChange={setShared}>
              <Checkbox.Content>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <span className="type-small">{t("console.ops.reports.view.share")}</span>
              </Checkbox.Content>
            </Checkbox>
            <Button isDisabled={!name.trim()} isPending={save.isPending} type="submit">
              {t("console.ops.reports.view.saveReport")}
            </Button>
          </form>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
