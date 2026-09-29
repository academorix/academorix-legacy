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

import { KpiStrip, MetricKpi } from "../analytics";
import { ModuleChip, runWithToast } from "../crud";
import { PageShell } from "../layout";
import { EmptyNote, ErrorNote, Panel, RowsSkeleton } from "../ui";
import {
  ExportButtons,
  PeriodSelect,
  PrintHeader,
  PrintStyles,
  ReportDataTable,
  ReportFilterFields,
  filterCount,
  useReportsCan,
} from "./kit";
import { ArrearsPayers, ReportChart } from "./report-charts";

/*
 * /reports/:key — one report: filters (scope, period, sport, team), headline figures, the
 * chart with its table, CSV export (audited), print-to-PDF, save, and schedule by email.
 * `?saved=srp_…` opens a saved report's filters.
 */

export function ReportView() {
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
  const q = useReport({ key: key ?? "attendance", filters, groupBy: groupBy as never }, allowed);

  if (!def)
    return (
      <PageShell title="Report" variant="list">
        <EmptyNote title="No such report">
          <Link className="text-link" to="/reports">
            Back to Reports &amp; exports
          </Link>
        </EmptyNote>
      </PageShell>
    );
  if (!allowed)
    return (
      <PageShell title={def.title} variant="list">
        <EmptyNote title="Your role can't see this report">
          {def.financeSensitive
            ? "Finance reports are for owners, admins and finance."
            : "Ask an owner or admin."}
        </EmptyNote>
      </PageShell>
    );

  const r = q.data;
  const currency = catalog.data?.currency ?? "AED";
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
              Schedule
            </Button>
          ) : null}
          <ExportButtons
            canExport={can.export}
            input={{ key: key!, filters, groupBy: groupBy as never }}
          />
        </div>
      }
      description={def.description}
      eyebrow={
        <Link className="type-small text-link underline-offset-4 hover:underline" to="/reports">
          Reports &amp; exports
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
      title={savedReport ? savedReport.name : def.title}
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
            <p className="type-small text-muted">
              Overdue as of today — ageing ignores the period.
            </p>
          )}
          {r ? <p className="type-small text-muted">{r.scopeLabel}</p> : null}
        </div>

        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : !r ? (
          <RowsSkeleton label="Running the report" rows={8} />
        ) : (
          <>
            <KpiStrip label="Key figures">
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
              <details className="mt-4 text-sm" open={r.data.key === "enrollment_funnel"}>
                <summary className="type-small cursor-pointer text-muted select-none print:hidden">
                  Show as table
                </summary>
                <div className="mt-2">
                  <ReportDataTable caption={r.title} table={r.table} />
                </div>
              </details>
            </Panel>
            {r.data.key === "arrears" ? (
              <Panel
                action={
                  <Link
                    className="type-small text-link underline-offset-4 hover:underline print:hidden"
                    to="/finance"
                  >
                    Chase from Finance
                  </Link>
                }
                title="Who owes what"
              >
                {r.data.payers.length ? (
                  <ArrearsPayers data={r.data} />
                ) : (
                  <EmptyNote illustration="pennant-win" title="Nothing overdue" />
                )}
              </Panel>
            ) : null}
            {r.data.key === "enrollment_funnel" && r.data.bySource.length ? (
              <Panel title="By source">
                <ReportDataTable
                  caption="Leads by source"
                  table={{
                    currency: null,
                    columns: [
                      { key: "s", label: "Source", kind: "text" },
                      { key: "l", label: "Leads", kind: "number" },
                      { key: "w", label: "Enrolled", kind: "number" },
                      { key: "c", label: "Conversion", kind: "percent" },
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
        )}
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
  const save = useSaveReport();
  const [name, setName] = useState(savedName ?? "");
  const [shared, setShared] = useState(true);
  const [open, setOpen] = useState(false);
  return (
    <Popover isOpen={open} onOpenChange={setOpen}>
      <Popover.Trigger>
        <Button size="sm" variant="secondary">
          <Bookmark aria-hidden className="size-4" />
          Save
        </Button>
      </Popover.Trigger>
      <Popover.Content className="w-80" placement="bottom end">
        <Popover.Dialog aria-label="Save report">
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
                "Report saved",
              ).then((ok) => ok && setOpen(false));
            }}
          >
            <TextField isRequired value={name} onChange={setName}>
              <Label>Name</Label>
              <Input placeholder="e.g. Monday attendance" />
            </TextField>
            <Checkbox isSelected={shared} onChange={setShared}>
              <Checkbox.Content>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <span className="text-sm">Share with everyone who can open it</span>
              </Checkbox.Content>
            </Checkbox>
            <Button isDisabled={!name.trim()} isPending={save.isPending} type="submit">
              Save report
            </Button>
          </form>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
