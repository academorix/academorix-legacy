import { useEnrollmentStats } from "@academorix/api/react";
import type { DashboardWidgetInstance } from "@academorix/domain";
import { useMemo } from "react";
import { Link } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { SummaryTable } from "@/components/platform/summary-table";
import { useI18n } from "@/lib/i18n";

import { useAssistantContext } from "../assistant";
import { formatWeekday } from "../format";
import { DashboardStudio, type DashboardWidget } from "../studio/dashboard-studio";
import { ErrorNote, PageHeader, Panel, RowsSkeleton } from "../ui";
import { ChartCard } from "./chart-card";
import { BarsChart } from "./charts";
import { useMetricFormat } from "./format";
import { KpiStrip, KpiStripSkeleton } from "./kpi-strip";
import { MetricKpi } from "./metric-kpi";
import { useAnalyticsScope } from "./scope";

/*
 * Enrolment dashboard (R1-44): new leads, how many become families, new registrations, the funnel
 * from first contact to won, and where leads come from. One read (the enrolment stats), shared by
 * the widgets; every figure opens the report or the list behind it.
 */

const link = "type-small text-link underline-offset-4 hover:underline";

const DEFAULT_LAYOUT: readonly DashboardWidgetInstance[] = [
  { id: "enrolment.kpis", span: 3 },
  { id: "enrolment.funnel", span: 2 },
  { id: "enrolment.sources", span: 1 },
];

/** Every widget reads the same stats query (the query cache dedupes it). */
function useStats() {
  const q = useEnrollmentStats(useAnalyticsScope());
  return { q, s: q.data };
}

export function EnrolmentDashboard() {
  const { t } = useI18n();
  useAssistantContext({
    kind: "dashboard",
    recordId: null,
    label: t("console.home.enrolment.title"),
  });
  const widgets = useMemo<DashboardWidget[]>(
    () => [
      {
        id: "enrolment.kpis",
        label: t("console.home.enrolment.kpis"),
        permission: "leads.manage",
        render: () => <EnrolmentKpis />,
      },
      {
        id: "enrolment.funnel",
        label: t("console.analytics.overview.funnel"),
        permission: "leads.manage",
        render: () => <Funnel />,
      },
      {
        id: "enrolment.sources",
        label: t("console.home.enrolment.sources"),
        permission: "leads.manage",
        render: () => <Sources />,
      },
    ],
    [t],
  );
  return (
    <DashboardStudio
      dashboardId="enrolment"
      defaults={DEFAULT_LAYOUT}
      header={(customize) => (
        <PageHeader
          actions={
            <>
              <Link className={link} to="/enrollment/leads">
                {t("console.home.enrolment.open")}
              </Link>
              {customize}
            </>
          }
          description={formatWeekday(new Date())}
          title={t("console.home.enrolment.title")}
        />
      )}
      widgets={widgets}
    />
  );
}

function EnrolmentKpis() {
  const { t } = useI18n();
  const { q, s } = useStats();
  const label = t("console.home.enrolment.kpis");
  if (q.isError)
    return (
      <Panel title={label}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </Panel>
    );
  if (!s) return <KpiStripSkeleton count={3} label={label} />;
  return (
    <KpiStrip label={label}>
      <MetricKpi
        comparison={t("console.analytics.vsPrev30d")}
        href="/enrollment/leads"
        label={t("console.home.enrolment.newLeads")}
        previous={s.newLeads.previous}
        value={s.newLeads.value}
      />
      <MetricKpi
        comparison={t("console.analytics.list.vsPrev90d")}
        href="/reports/enrollment_funnel"
        kind="percent"
        label={t("console.home.enrolment.conversion")}
        previous={s.conversion.previous}
        value={s.conversion.value}
      />
      <MetricKpi
        comparison={t("console.analytics.vsPrev30d")}
        href="/enrollment/registrations"
        label={t("console.analytics.kpi.newRegistrations")}
        previous={s.newRegistrations.previous}
        value={s.newRegistrations.value}
      />
    </KpiStrip>
  );
}

function Funnel() {
  const { t } = useI18n();
  const f = useMetricFormat();
  const { q, s } = useStats();
  const steps = (s?.funnel.steps ?? []).map((x) => ({ step: x.label, reached: x.reached }));
  return (
    <ChartCard
      description={t("console.analytics.overview.funnelHint")}
      error={q.error}
      href="/reports/enrollment_funnel"
      isEmpty={!!s && steps.every((x) => !x.reached)}
      isLoading={!s}
      summary={
        s
          ? t("console.analytics.overview.funnelSummary", {
              leads: steps[0]?.reached ?? 0,
              won: steps[steps.length - 1]?.reached ?? 0,
              rate: f.value(s.funnel.overall, "percent"),
            })
          : undefined
      }
      title={t("console.analytics.overview.funnel")}
      onRetry={() => void q.refetch()}
    >
      <BarsChart
        horizontal
        data={steps}
        series={[{ key: "reached", label: t("console.analytics.series.reached") }]}
        x="step"
      />
    </ChartCard>
  );
}

function Sources() {
  const { t } = useI18n();
  const f = useMetricFormat();
  const { q, s } = useStats();
  return (
    <Panel bodyClassName="px-0" title={t("console.home.enrolment.sources")}>
      {q.isError ? (
        <div className="px-4">
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </div>
      ) : !s ? (
        <div className="px-4">
          <RowsSkeleton rows={3} />
        </div>
      ) : !s.bySource.length ? (
        <EmptyState
          className="py-6"
          title={t("console.home.enrolment.noSources")}
          why={t("console.home.enrolment.noSourcesWhy")}
        />
      ) : (
        <SummaryTable
          caption={t("console.home.enrolment.sources")}
          className="px-4"
          columns={[
            {
              id: "source",
              header: t("console.home.enrolment.source"),
              cell: (r) => <span className="font-semibold">{r.source}</span>,
            },
            {
              id: "leads",
              header: t("console.home.enrolment.leads"),
              align: "end",
              cell: (r) => f.value(r.leads),
            },
            {
              id: "won",
              header: t("console.home.enrolment.won"),
              align: "end",
              cell: (r) => f.value(r.won),
            },
          ]}
          getRowId={(r) => r.source}
          minWidth={280}
          rows={s.bySource}
        />
      )}
    </Panel>
  );
}
