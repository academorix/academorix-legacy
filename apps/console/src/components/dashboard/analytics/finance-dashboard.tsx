import { useCreditForecast, useFinanceStats } from "@academorix/api/react";
import type { DashboardWidgetInstance } from "@academorix/domain";
import { useMemo } from "react";
import { Link } from "react-router";

import { Kpi } from "@/components/platform/kpi";
import { SummaryTable } from "@/components/platform/summary-table";
import { useI18n } from "@/lib/i18n";

import { GetAppsCard } from "@/components/dashboard/apps/get-apps";
import { useAssistantContext } from "../assistant";
import { formatWeekday } from "../format";
import { DashboardStudio, type DashboardWidget } from "../studio/dashboard-studio";
import { ErrorNote, PageHeader, Panel } from "../ui";
import { ChartCard } from "./chart-card";
import { PayoutWidget, WorstOverdueWidget } from "./finance-home-widgets";
import { BarsChart, BilledCollectedChart, SERIES } from "./charts";
import { useMetricFormat } from "./format";
import { KpiStrip, KpiStripSkeleton } from "./kpi-strip";
import { MetricKpi } from "./metric-kpi";
import { useAnalyticsScope } from "./scope";
import { SessionReportsPanel } from "./session-reports";

/*
 * Home for finance: collected vs due, what is overdue and for how long, how reliably families
 * pay on time, and refunds — one strip of five figures, the charts and lists as widgets, each
 * opening the report behind it.
 * Money a second-region branch bills in another currency is listed apart, never added (row
 * 2.48); money converted at a frozen rate shows as billed beside its converted amount. Every
 * block is a widget on Dashboard Studio (spec 051 §7).
 */

const link = "type-small text-link underline-offset-4 hover:underline";

/** Finance opens on money in and out: the figures, the next payout, what is overdue and for how long. */
const DEFAULT_LAYOUT: readonly DashboardWidgetInstance[] = [
  { id: "finance.kpis", span: 3 },
  { id: "finance.payout", span: 1 },
  { id: "finance.ageing", span: 1 },
  { id: "finance.worst", span: 1 },
  { id: "finance.refunds", span: 1 },
  { id: "finance.cardPayments", span: 1 },
  { id: "finance.billed", span: 3 },
  { id: "finance.otherCurrencies", span: 3 },
  { id: "finance.convertedCurrencies", span: 3 },
  { id: "finance.creditForecast", span: 3 },
  { id: "finance.sessionReports", span: 3 },
];

export function FinanceDashboard() {
  const { t } = useI18n();
  useAssistantContext({
    kind: "dashboard",
    recordId: null,
    label: t("console.analytics.finance.title"),
  });
  const widgets = useMemo<DashboardWidget[]>(
    () => [
      {
        id: "finance.kpis",
        label: t("console.analytics.finance.kpis"),
        permission: "reports.finance",
        render: () => <FinanceKpis />,
      },
      {
        id: "finance.payout",
        label: t("console.home.finance.payout.title"),
        permission: "reports.finance",
        render: () => <PayoutWidget />,
      },
      {
        id: "finance.refunds",
        label: t("console.analytics.finance.refunds"),
        permission: "reports.finance",
        render: () => <Refunds />,
      },
      {
        id: "finance.cardPayments",
        label: t("console.analytics.finance.cardSuccess"),
        permission: "reports.finance",
        render: () => <CardPayments />,
      },
      {
        id: "finance.worst",
        label: t("console.home.finance.worst.title"),
        permission: "reports.finance",
        render: () => <WorstOverdueWidget />,
      },
      {
        id: "finance.billed",
        label: t("console.analytics.finance.billed"),
        permission: "reports.finance",
        render: () => <Billed />,
      },
      {
        id: "finance.ageing",
        label: t("console.analytics.finance.ageing"),
        permission: "reports.finance",
        render: () => <Ageing />,
      },
      {
        id: "finance.otherCurrencies",
        label: t("console.analytics.finance.otherCurrencies"),
        render: () => <OtherCurrencies />,
      },
      {
        id: "finance.convertedCurrencies",
        label: t("console.analytics.finance.convertedCurrencies"),
        render: () => <ConvertedCurrencies />,
      },
      {
        id: "finance.creditForecast",
        label: t("console.analytics.finance.creditForecast"),
        render: () => <CreditForecastPanel />,
      },
      {
        id: "finance.sessionReports",
        label: t("console.analytics.finance.sessionReports"),
        render: () => <SessionReportsPanel />,
      },
    ],
    [t],
  );

  return (
    <DashboardStudio
      dashboardId="finance"
      defaults={DEFAULT_LAYOUT}
      header={(customize) => (
        <PageHeader
          actions={
            <>
              <Link className={link} to="/finance/overview">
                {t("console.analytics.finance.pnl")}
              </Link>
              {customize}
            </>
          }
          description={formatWeekday(new Date())}
          title={t("console.analytics.finance.title")}
        />
      )}
      widgets={widgets}
    >
      <GetAppsCard />
    </DashboardStudio>
  );
}

/** Every widget reads the same stats query (the query cache dedupes it). */
function useStats() {
  const q = useFinanceStats(useAnalyticsScope());
  return { q, s: q.data };
}

function FinanceKpis() {
  const { t } = useI18n();
  const { q, s } = useStats();
  if (q.isError)
    return (
      <Panel title={t("console.analytics.finance.kpis")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </Panel>
    );
  if (!s) return <KpiStripSkeleton count={5} label={t("console.analytics.finance.kpis")} />;
  return (
    <KpiStrip label={t("console.analytics.finance.kpis")}>
      {/* The server reports collections by month, not by day: said so, never filled in. */}
      <Kpi
        emptyNote={t("console.home.finance.todayNotServed")}
        label={t("console.home.finance.collectedToday")}
        state="empty"
      />
      <MetricKpi
        comparison={t("console.analytics.vsLastMonthToDate")}
        currency={s.currency}
        href="/reports/revenue"
        kind="money"
        label={t("console.analytics.kpi.collectedThisMonth")}
        previous={s.collected.previous}
        spark={s.monthly.map((m) => m.collectedMinor)}
        value={s.collected.value}
      />
      <MetricKpi
        comparison={t("console.analytics.vsLastMonthToDate")}
        currency={s.currency}
        goodWhen="neither"
        href="/finance/invoices"
        kind="money"
        label={t("console.analytics.finance.invoiced")}
        previous={s.invoiced.previous}
        value={s.invoiced.value}
      />
      <MetricKpi
        comparison={t("console.analytics.vs30dAgo")}
        currency={s.currency}
        goodWhen="down"
        href="/reports/arrears"
        kind="money"
        label={t("console.analytics.kpi.overdue")}
        previous={s.overdue.previous}
        value={s.overdue.value}
      />
      <MetricKpi
        comparison={t("console.analytics.vsPrev30d")}
        href="/finance/invoices"
        kind="percent"
        label={t("console.analytics.finance.onTime")}
        previous={s.onTimeRate.previous}
        value={s.onTimeRate.value}
      />
    </KpiStrip>
  );
}

/** Card payments and refunds sit in their own widgets: the KPI group keeps to five figures. */
function CardPayments() {
  const { t } = useI18n();
  const { q, s } = useStats();
  if (q.isError)
    return (
      <Panel title={t("console.analytics.finance.cardSuccess")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </Panel>
    );
  if (!s) return <KpiStripSkeleton count={1} label={t("console.analytics.finance.cardSuccess")} />;
  return (
    <KpiStrip label={t("console.analytics.finance.cardSuccess")}>
      <MetricKpi
        comparison={t("console.analytics.vsPrev30d")}
        href="/finance/invoices"
        kind="percent"
        label={t("console.analytics.finance.cardSuccess")}
        previous={s.cardSuccessRate.previous}
        value={s.cardSuccessRate.value}
      />
    </KpiStrip>
  );
}

function Refunds() {
  const { t } = useI18n();
  const f = useMetricFormat();
  const { q, s } = useStats();
  if (q.isError)
    return (
      <Panel title={t("console.analytics.finance.refunds")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </Panel>
    );
  if (!s) return <KpiStripSkeleton count={1} label={t("console.analytics.finance.refunds")} />;
  return (
    <KpiStrip label={t("console.analytics.finance.refunds")}>
      <MetricKpi
        comparison={t("console.analytics.vsPrev30d")}
        detail={f.value(s.refunds.amountMinor.value, "money", s.currency)}
        goodWhen="down"
        href="/commerce/refunds"
        label={t("console.analytics.finance.refunds")}
        previous={s.refunds.count.previous}
        value={s.refunds.count.value}
      />
    </KpiStrip>
  );
}

function Billed() {
  const { t, format } = useI18n();
  const f = useMetricFormat();
  const { q, s } = useStats();
  const monthly = (s?.monthly ?? []).map((m) => ({
    month: format.date(`${m.month}-15`, { month: "short" }),
    invoiced: m.invoicedMinor,
    collected: m.collectedMinor,
  }));
  return (
    <ChartCard
      description={t("console.analytics.finance.billedHint")}
      error={q.error}
      href="/reports/revenue"
      isEmpty={!!s && monthly.every((m) => !m.invoiced && !m.collected)}
      isLoading={!s}
      legend={[
        { label: t("console.analytics.series.invoiced"), color: SERIES[0] },
        { label: t("console.analytics.series.collected"), color: SERIES[1] },
      ]}
      summary={
        s
          ? t("console.analytics.overview.revenueSummary", {
              collected: f.value(
                monthly.reduce((a, m) => a + m.collected, 0),
                "money",
                s.currency,
              ),
              invoiced: f.value(
                monthly.reduce((a, m) => a + m.invoiced, 0),
                "money",
                s.currency,
              ),
            })
          : undefined
      }
      title={t("console.analytics.finance.billed")}
      onRetry={() => void q.refetch()}
    >
      <BilledCollectedChart
        billed={{ key: "invoiced", label: t("console.analytics.series.invoiced") }}
        collected={{ key: "collected", label: t("console.analytics.series.collected") }}
        currency={s?.currency ?? ""}
        data={monthly}
        x="month"
      />
    </ChartCard>
  );
}

function Ageing() {
  const { t } = useI18n();
  const f = useMetricFormat();
  const { q, s } = useStats();
  const ageing = (s?.ageing ?? []).map((b) => ({ bucket: b.label, amount: b.amountMinor }));
  return (
    <ChartCard
      description={t("console.analytics.finance.ageingHint")}
      emptyTitle={t("console.analytics.finance.nothingOverdue")}
      error={q.error}
      href="/reports/arrears"
      isEmpty={!!s && ageing.every((b) => !b.amount)}
      isLoading={!s}
      summary={
        s
          ? t("console.analytics.finance.ageingSummary", {
              total: f.value(s.overdue.value, "money", s.currency),
              over60: f.value(
                s.ageing
                  .filter((b) => b.id === "61_90" || b.id === "90_plus")
                  .reduce((a, b) => a + b.amountMinor, 0),
                "money",
                s.currency,
              ),
            })
          : undefined
      }
      title={t("console.analytics.finance.ageing")}
      onRetry={() => void q.refetch()}
    >
      <BarsChart
        currency={s?.currency}
        data={ageing}
        kind="money"
        series={[{ key: "amount", label: t("console.analytics.kpi.overdue") }]}
        x="bucket"
      />
    </ChartCard>
  );
}

/** Other-currency totals, never converted or added to the reporting currency (row 2.48). */
function OtherCurrencies() {
  const { t } = useI18n();
  const f = useMetricFormat();
  const { s } = useStats();
  if (!s?.otherCurrencies.length) return null;
  return (
    <Panel
      bodyClassName="px-0"
      description={t("console.analytics.finance.otherCurrenciesHint")}
      title={t("console.analytics.finance.otherCurrencies")}
    >
      <SummaryTable
        caption={t("console.analytics.finance.otherCurrencies")}
        className="px-4"
        columns={[
          {
            id: "currency",
            header: t("console.analytics.finance.currency"),
            cell: (r) => <span className="font-semibold">{r.currency}</span>,
          },
          {
            id: "invoiced",
            header: t("console.analytics.series.invoiced"),
            align: "end",
            cell: (r) => f.value(r.invoicedMinor, "money", r.currency),
          },
          {
            id: "collected",
            header: t("console.analytics.series.collected"),
            align: "end",
            cell: (r) => f.value(r.collectedMinor, "money", r.currency),
          },
          {
            id: "overdue",
            header: t("console.analytics.kpi.overdue"),
            align: "end",
            cell: (r) => f.value(r.overdueMinor, "money", r.currency),
          },
        ]}
        getRowId={(r) => r.currency}
        minWidth={480}
        rows={s.otherCurrencies}
      />
    </Panel>
  );
}

/** Other-currency money already in the totals: as billed, beside its frozen converted amount. */
function ConvertedCurrencies() {
  const { t } = useI18n();
  const f = useMetricFormat();
  const { s } = useStats();
  if (!s?.convertedCurrencies.length) return null;
  return (
    <Panel
      bodyClassName="px-0"
      description={t("console.analytics.finance.convertedCurrenciesHint", {
        currency: s.currency,
      })}
      title={t("console.analytics.finance.convertedCurrencies")}
    >
      <SummaryTable
        caption={t("console.analytics.finance.convertedCurrencies")}
        className="px-4"
        columns={[
          {
            id: "currency",
            header: t("console.analytics.finance.currency"),
            cell: (r) => <span className="font-semibold">{r.currency}</span>,
          },
          {
            id: "invoiced",
            header: t("console.analytics.series.invoiced"),
            align: "end",
            cell: (r) => f.value(r.invoicedMinor, "money", r.currency),
          },
          {
            id: "invoicedReporting",
            header: t("console.analytics.finance.inReporting", { currency: s.currency }),
            align: "end",
            cell: (r) => f.value(r.invoicedReportingMinor, "money", s.currency),
          },
          {
            id: "collected",
            header: t("console.analytics.series.collected"),
            align: "end",
            cell: (r) => f.value(r.collectedMinor, "money", r.currency),
          },
          {
            id: "collectedReporting",
            header: t("console.analytics.finance.inReporting", { currency: s.currency }),
            align: "end",
            cell: (r) => f.value(r.collectedReportingMinor, "money", s.currency),
          },
        ]}
        getRowId={(r) => r.currency}
        minWidth={600}
        rows={s.convertedCurrencies}
      />
    </Panel>
  );
}

/**
 * Spec 058 E.43: session-credit burn — units left, the expected weekly use, weeks of cover and
 * units expected to expire unused. Counts only; hidden without `entitlements.view` or history.
 */
function CreditForecastPanel() {
  const { t } = useI18n();
  const q = useCreditForecast();
  const c = q.data;
  if (!c || c.basedOn === 0) return null;
  const cover =
    c.weeksOfCover === null
      ? t("console.analytics.finance.forecast.noUse")
      : t("console.analytics.finance.forecast.weeks", { count: Math.round(c.weeksOfCover) });
  return (
    <Panel
      description={t("console.analytics.finance.forecast.hint", { weeks: c.basedOn })}
      title={t("console.analytics.finance.creditForecast")}
    >
      {/* Credit units, not money: plain counts on the KPI primitive (E23). */}
      <KpiStrip label={t("console.analytics.finance.creditForecast")}>
        <MetricKpi label={t("console.analytics.finance.forecast.available")} value={c.available} />
        <MetricKpi
          label={t("console.analytics.finance.forecast.weeklyBurn")}
          value={Math.round(c.weeklyBurn)}
        />
        <MetricKpi
          display={cover}
          label={t("console.analytics.finance.forecast.cover")}
          value={c.weeksOfCover === null ? null : Math.round(c.weeksOfCover)}
        />
        <MetricKpi
          label={t("console.analytics.finance.forecast.expiring")}
          value={Math.round(c.expectedExpiredUnits)}
        />
      </KpiStrip>
    </Panel>
  );
}
