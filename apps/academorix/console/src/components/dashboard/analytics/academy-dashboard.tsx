import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import type { AnalyticsOverview } from "@academorix/api";
import { useAnalyticsOverview, useFlag, useSessionFillForecast } from "@academorix/api/react";
import type { DashboardWidgetInstance, WidgetConfig } from "@academorix/domain";
import { useActiveScope, useAllOfLevel, useScopeLevels } from "@academorix/tenancy";
import { Button } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { SummaryTable } from "@/components/platform/summary-table";

import { useConsoleSession } from "@/components/console-session/console-session";
import { useNow } from "@/hooks/use-now";
import { useI18n } from "@/components/i18n/i18n";
import { pathEnabled } from "@/functions/modules.function";

import { useGetAppsCard } from "@/components/dashboard/apps/get-apps";
import { useAssistantContext } from "../assistant";
import { EventRow } from "../event-row";
import { formatDateTime, formatWeekday } from "../format";
import { useOverview } from "../refine";
import { useOnboardingResumeCard } from "@/components/onboarding/resume-card";

import { useOnboardingChecklistCard } from "../onboarding/onboarding-checklist";
import { HeadNewButton } from "@/components/platform/shell/rail/new-menu";
import { RaiseConcernAction } from "../safety/raise-concern-action";
import { useFamiliesToChaseCard } from "../families/families-to-chase";
import {
  DashboardStudio,
  type DashboardWidget,
  type DashboardWidgetSetting,
} from "../studio/dashboard-studio";
import { ErrorNote, PageHeader, Panel } from "../ui";
import { ChartCard } from "./chart-card";
import { AssistantBrief, BranchSegment, HomePeriodPicker, LiveStrip } from "./home-parts";
import { DEFAULT_HOME_PERIOD, periodMonths, periodWeeks } from "./home-period-model";
import { EngagementWidget } from "./engagement-widget";
import { BarsChart, TrendChart } from "./charts";
import { useMetricFormat } from "./format";
import { KpiStrip, KpiStripSkeleton } from "./kpi-strip";
import { MetricKpi } from "./metric-kpi";
import { useAnalyticsScope } from "./scope";
import { useIsKiosk } from "../studio/kiosk-privacy";
import { HandoverTodayWidget } from "../workforce/handover-today-widget";
import { StaffTodayWidget } from "../workforce/staff-today-widget";

/*
 * Home for owners, admins and branch managers, built on Dashboard Studio (spec 051 §7): a
 * widget registry (KPI strip, attendance 12 weeks, enrolment funnel, revenue 6 months, today,
 * branches side by side) laid out by the member's layout, else the academy default, else
 * DEFAULT_LAYOUT. The header scope switcher narrows it to one branch; money needs
 * `reports.finance` (a branch manager never gets the revenue widget). Every tile and chart
 * opens the report behind it.
 *
 * The page head (ACA-2679, the boards): the period picker ("This term"), the dashboard's own
 * controls and the one lime button, New. "Raise a concern" is not in the head: it sits on the live
 * strip's row, always in reach and never among the head's buttons.
 */

const link = "type-small text-link underline-offset-4 hover:underline";

/** Period choices: the most recent N points of the overview series. */
const WEEKS = ["4", "8", "12"] as const;
const MONTHS = ["3", "6"] as const;
type Weeks = (typeof WEEKS)[number];
type Months = (typeof MONTHS)[number];

/** The period setting; its default (the last choice) is the full series the server returns. */
const periodSetting = (
  label: string,
  choices: { id: string; label: string }[],
): DashboardWidgetSetting[] => [
  { key: "period", label, default: choices[choices.length - 1]!.id, choices },
];

/** The coded default — the layout before anyone customises it (the admin's). */
const DEFAULT_LAYOUT: readonly DashboardWidgetInstance[] = [
  { id: "academy.brief", span: 3 },
  { id: "academy.kpis", span: 3 },
  { id: "academy.attendance", span: 2 },
  { id: "academy.funnel", span: 1 },
  { id: "academy.revenue", span: 2 },
  { id: "academy.today", span: 1 },
  { id: "academy.retention", span: 1 },
  { id: "academy.branches", span: 3 },
  { id: "academy.sessionFill", span: 3 },
  { id: "academy.engagement", span: 3 },
];

/** The owner opens on money and the funnel: what the academy earns and where families come from. */
const OWNER_LAYOUT: readonly DashboardWidgetInstance[] = [
  { id: "academy.brief", span: 3 },
  { id: "academy.kpis", span: 3 },
  { id: "academy.revenue", span: 2 },
  { id: "academy.funnel", span: 1 },
  { id: "academy.attendance", span: 2 },
  { id: "academy.today", span: 1 },
  { id: "academy.retention", span: 1 },
  { id: "academy.branches", span: 3 },
  { id: "academy.engagement", span: 3 },
  { id: "academy.sessionFill", span: 3 },
];

/** A branch manager opens on the day: today, attendance, their branch side by side. No revenue. */
const BRANCH_MANAGER_LAYOUT: readonly DashboardWidgetInstance[] = [
  { id: "academy.brief", span: 3 },
  { id: "academy.kpis", span: 3 },
  { id: "academy.today", span: 1 },
  { id: "academy.attendance", span: 2 },
  { id: "academy.sessionFill", span: 3 },
  { id: "academy.funnel", span: 1 },
  { id: "academy.retention", span: 1 },
  { id: "academy.staffToday", span: 1 },
  { id: "academy.branches", span: 2 },
  { id: "academy.engagement", span: 3 },
];

/** The starting layout for a role on the overview (R1-31); the academy default and the person's own win over it. */
export function overviewLayoutFor(
  role: string | null | undefined,
): readonly DashboardWidgetInstance[] {
  if (role === "owner") return OWNER_LAYOUT;
  if (role === "branch_manager") return BRANCH_MANAGER_LAYOUT;
  return DEFAULT_LAYOUT;
}

export function AcademyDashboard() {
  const { t } = useI18n();
  const role = useConsoleSession().me?.consoleRole ?? null;
  // Starts the widgets' one shared read while the body waits for its first paint.
  useOverviewData();
  // First-run cards, in order: set-up for a self-served academy (hidden for the demo academy), a
  // journey left with "Finish later" (spec 045), families to chase, the apps. Each is decided once,
  // before the body paints (dashboard-studio, first-run-model).
  const firstRun = [
    useOnboardingChecklistCard(),
    useOnboardingResumeCard(),
    useFamiliesToChaseCard(),
    useGetAppsCard(),
  ];
  useAssistantContext({
    kind: "dashboard",
    recordId: null,
    label: t("console.analytics.academyDashboard.academyOverview"),
  });
  const defaults = useMemo(() => overviewLayoutFor(role), [role]);
  // The head's "This term" picker: a view choice that narrows the charts below, not a stored setting.
  const [period, setPeriod] = useState(DEFAULT_HOME_PERIOD);
  const handoverOn = useFlag("workforce.handover") === true;

  // This dashboard's widget registry. A widget the role may not see says so (`permission`).
  const widgets = useMemo<DashboardWidget[]>(
    () => [
      // The Assistant brief (DashOwner): first in every starting layout, above the figures it reads.
      {
        id: "academy.brief",
        label: t("console.home.brief.title"),
        render: () => <AssistantBrief />,
      },
      { id: "academy.kpis", label: t("console.analytics.overview.kpis"), render: () => <Kpis /> },
      {
        id: "academy.retention",
        label: t("console.analytics.kpi.retention"),
        render: () => <Retention />,
      },
      {
        id: "academy.attendance",
        label: t("console.analytics.series.attendance"),
        settings: periodSetting(
          t("console.studio.period", { widget: t("console.analytics.series.attendance") }),
          WEEKS.map((id) => ({ id, label: t(`console.studio.weeks.${id}`) })),
        ),
        render: (c) => <AttendanceTrend weeks={periodWeeks(period, c.period as Weeks)} />,
      },
      {
        id: "academy.funnel",
        label: t("console.analytics.overview.funnel"),
        render: () => <Funnel />,
      },
      {
        id: "academy.revenue",
        label: t("console.analytics.overview.revenueWidget"),
        permission: "reports.finance",
        settings: periodSetting(
          t("console.studio.period", {
            widget: t("console.analytics.overview.revenueWidget"),
          }),
          MONTHS.map((id) => ({ id, label: t(`console.studio.months.${id}`) })),
        ),
        render: (c: WidgetConfig) => <Revenue months={periodMonths(period, c.period as Months)} />,
      },
      {
        id: "academy.today",
        label: t("console.analytics.overview.today"),
        render: () => <Today />,
      },
      {
        id: "academy.staffToday",
        label: t("console.home.workforce.today.title"),
        permission: "workforce.view",
        render: () => <StaffTodayWidget />,
      },
      // Shift handovers written today (ACA-1507): only while the academy has `workforce.handover` on.
      ...(handoverOn
        ? [
            {
              id: "academy.handoverToday",
              label: t("console.home.workforce.handover.title"),
              permission: "workforce.view",
              render: () => <HandoverTodayWidget />,
            },
          ]
        : []),
      {
        id: "academy.branches",
        label: t("console.analytics.branches.title"),
        render: () => <Branches />,
      },
      {
        id: "academy.sessionFill",
        label: t("console.analytics.sessionFill.title"),
        render: () => <SessionFill />,
      },
      {
        id: "academy.engagement",
        label: t("console.analytics.engagement.title"),
        render: () => <EngagementWidget />,
      },
    ],
    [t, handoverOn, period],
  );

  return (
    <DashboardStudio
      dashboardId="overview"
      defaults={defaults}
      header={(customize) => (
        // HomeHero's live strip above the head, DashOwner's branch segment under it.
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1">
            <LiveStrip />
            <RaiseConcernAction variant="ghost" />
          </div>
          <PageHeader
            actions={
              <>
                <HomePeriodPicker value={period} onChange={setPeriod} />
                {customize}
                <HeadNewButton />
              </>
            }
            description={<OverviewDescription />}
            title={t("console.analytics.overview.title")}
          />
          <BranchSegment />
        </div>
      )}
      links={
        pathEnabled("/reports")
          ? [{ id: "reports", label: t("console.analytics.reportsLink"), to: "/reports" }]
          : []
      }
      firstRun={firstRun}
      widgets={widgets}
    />
  );
}

/**
 * "Friday · All branches": the day and the branch the dashboard covers (the header switcher's
 * branch, or the nearest branch above the chosen team), in the tenant's words and the reader's
 * language. Read from the session's tenancy, not from the overview read, so it is in its final
 * words on the first paint; one line (the full text in its title), so its height never changes.
 */
export function OverviewDescription() {
  const description = useOverviewDescription();
  return (
    <span className="block truncate" title={description}>
      {description}
    </span>
  );
}

function useOverviewDescription(): string {
  const now = useNow();
  const { t } = useI18n();
  const { branchScopeId } = useAnalyticsScope();
  const { scopes } = useScopeLevels();
  const allOf = useAllOfLevel();
  const branch = branchScopeId ? scopes.find((s) => s.id === branchScopeId)?.name : undefined;
  const scope = branch ?? allOf("branch", t("console.athletes.list.allBranches"));
  return `${formatWeekday(new Date(now))} · ${scope}`;
}

/** Every widget reads the same overview query (one request — the query cache dedupes it). */
function useOverviewData() {
  const scope = useAnalyticsScope();
  const q = useAnalyticsOverview(scope);
  return { q, o: q.data };
}

function Kpis() {
  const { t } = useI18n();
  const { q, o } = useOverviewData();
  const k = o?.kpis;
  // A wall is read by the room: no money on it, whoever is signed in (kiosk-model.ts).
  const kiosk = useIsKiosk();
  if (q.isError)
    return (
      <Panel title={t("console.analytics.overview.kpis")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </Panel>
    );
  if (!o || !k) return <KpiStripSkeleton count={5} label={t("console.analytics.overview.kpis")} />;
  return (
    <KpiStrip label={t("console.analytics.overview.kpis")}>
      <MetricKpi
        comparison={t("console.analytics.vs30dAgo")}
        href="/people/athletes"
        label={t("console.analytics.kpi.activeAthletes")}
        previous={k.activeAthletes.previous}
        value={k.activeAthletes.value}
      />
      <MetricKpi
        comparison={t("console.analytics.vsPrev30d")}
        href="/attendance/analytics"
        kind="percent"
        label={t("console.analytics.kpi.attendance30d")}
        previous={k.attendanceRate.previous}
        spark={o.attendanceWeekly.map((p) => p.rate)}
        value={k.attendanceRate.value}
      />
      {k.collectedThisMonth && !kiosk ? (
        <MetricKpi
          comparison={t("console.analytics.vsLastMonthToDate")}
          currency={o.currency}
          href="/reports/revenue"
          kind="money"
          label={t("console.analytics.kpi.collectedThisMonth")}
          previous={k.collectedThisMonth.previous}
          spark={o.revenueMonthly?.map((m) => m.collectedMinor)}
          value={k.collectedThisMonth.value}
        />
      ) : null}
      {k.overdue && !kiosk ? (
        <MetricKpi
          comparison={t("console.analytics.vs30dAgo")}
          currency={o.currency}
          goodWhen="down"
          href="/reports/arrears"
          kind="money"
          label={t("console.analytics.kpi.overdue")}
          previous={k.overdue.previous}
          value={k.overdue.value}
        />
      ) : null}
      <MetricKpi
        comparison={t("console.analytics.vsPrev30d")}
        href="/reports/enrollment_funnel"
        label={t("console.analytics.kpi.newRegistrations")}
        previous={k.newRegistrations.previous}
        value={k.newRegistrations.value}
      />
    </KpiStrip>
  );
}

/** Retention · 6 months: its own widget (the KPI group keeps to five figures, the board's cap). */
function Retention() {
  const { t } = useI18n();
  const { q, o } = useOverviewData();
  const k = o?.kpis;
  if (q.isError)
    return (
      <Panel title={t("console.analytics.kpi.retention")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </Panel>
    );
  if (!o || !k) return <KpiStripSkeleton count={1} label={t("console.analytics.kpi.retention")} />;
  return (
    <KpiStrip label={t("console.analytics.kpi.retention")}>
      <MetricKpi
        comparison={t("console.analytics.vsPrev6m")}
        href="/reports/retention"
        kind="percent"
        label={t("console.analytics.kpi.retention")}
        previous={k.retention.previous}
        value={k.retention.value}
      />
    </KpiStrip>
  );
}

function AttendanceTrend({ weeks }: { weeks: Weeks }) {
  const { t, format } = useI18n();
  const f = useMetricFormat();
  const { q, o } = useOverviewData();
  const periodLabel = t(`console.studio.weeks.${weeks}`);
  const week = (d: string) => format.date(d, { day: "numeric", month: "short" });
  const points = (o?.attendanceWeekly ?? []).slice(-Number(weeks));
  const weekly = points.map((p) => ({
    week: week(p.weekStart),
    rate: p.rate,
  }));
  const firstRate = points.find((p) => p.rate !== null)?.rate ?? null;
  const lastRate = [...points].reverse().find((p) => p.rate !== null)?.rate ?? null;
  return (
    <ChartCard
      description={t("console.analytics.overview.attendanceHint")}
      error={q.error}
      href="/attendance/analytics"
      isEmpty={!!o && firstRate === null}
      isLoading={!o}
      summary={t("console.analytics.overview.attendanceSummaryPeriod", {
        from: f.value(firstRate, "percent"),
        to: f.value(lastRate, "percent"),
        period: periodLabel,
      })}
      title={t("console.analytics.overview.attendanceTitle", { period: periodLabel })}
      onRetry={() => void q.refetch()}
    >
      <TrendChart
        data={weekly}
        kind="percent"
        series={[{ key: "rate", label: t("console.analytics.series.attendance") }]}
        x="week"
      />
    </ChartCard>
  );
}

function Funnel() {
  const { t } = useI18n();
  const f = useMetricFormat();
  const { q, o } = useOverviewData();
  const funnel = (o?.funnel?.steps ?? []).map((s) => ({ step: s.label, reached: s.reached }));
  return (
    <ChartCard
      description={t("console.analytics.overview.funnelHint")}
      error={q.error}
      href="/reports/enrollment_funnel"
      isEmpty={!!o && (!o.funnel || funnel.every((s) => !s.reached))}
      isLoading={!o}
      summary={
        o?.funnel
          ? t("console.analytics.overview.funnelSummary", {
              leads: funnel[0]?.reached ?? 0,
              won: funnel[funnel.length - 1]?.reached ?? 0,
              rate: f.value(o.funnel.overall, "percent"),
            })
          : undefined
      }
      title={t("console.analytics.overview.funnel")}
      onRetry={() => void q.refetch()}
    >
      <BarsChart
        horizontal
        data={funnel}
        series={[{ key: "reached", label: t("console.analytics.series.reached") }]}
        x="step"
      />
    </ChartCard>
  );
}

function Revenue({ months }: { months: Months }) {
  const { t, format } = useI18n();
  const f = useMetricFormat();
  const { q, o } = useOverviewData();
  // The server leaves revenue out where the caller has no money access at this scope.
  if (o && !o.revenueMonthly) return null;
  const periodLabel = t(`console.studio.months.${months}`);
  const month = (ym: string) => format.date(`${ym}-15`, { month: "short" });
  const revenue = (o?.revenueMonthly ?? []).slice(-Number(months)).map((m) => ({
    month: month(m.month),
    invoiced: m.invoicedMinor,
    collected: m.collectedMinor,
  }));
  return (
    <ChartCard
      description={t("console.analytics.overview.revenueHint")}
      error={q.error}
      href="/reports/revenue"
      isEmpty={!!o && revenue.every((m) => !m.invoiced && !m.collected)}
      isLoading={!o}
      legend={[
        { label: t("console.analytics.series.invoiced"), color: "var(--chart-1)" },
        { label: t("console.analytics.series.collected"), color: "var(--chart-3)" },
      ]}
      summary={
        o
          ? t("console.analytics.overview.revenueSummaryPeriod", {
              period: periodLabel,
              collected: f.value(
                revenue.reduce((a, m) => a + m.collected, 0),
                "money",
                o.currency,
              ),
              invoiced: f.value(
                revenue.reduce((a, m) => a + m.invoiced, 0),
                "money",
                o.currency,
              ),
            })
          : undefined
      }
      title={t("console.analytics.overview.revenueTitle", { period: periodLabel })}
      onRetry={() => void q.refetch()}
    >
      <BarsChart
        currency={o?.currency}
        data={revenue}
        kind="money"
        series={[
          { key: "invoiced", label: t("console.analytics.series.invoiced") },
          { key: "collected", label: t("console.analytics.series.collected") },
        ]}
        x="month"
      />
    </ChartCard>
  );
}

function Today() {
  const { t } = useI18n();
  const overview = useOverview();
  return (
    <Panel
      action={
        <Link className={link} to="/schedule/calendar">
          {t("console.analytics.overview.schedule")}
        </Link>
      }
      bodyClassName="pb-2"
      title={t("console.analytics.overview.today")}
    >
      <PageState
        error={overview.error}
        isPending={!overview.data}
        onRetry={() => void overview.refetch()}
        rows={3}
      >
        {overview.data ? (
          overview.data.today.length ? (
            <div className="divide-y divide-separator">
              {[...overview.data.today]
                .sort((a, b) => a.event.startsAt.localeCompare(b.event.startsAt))
                .slice(0, 6)
                .map((e) => (
                  <EventRow key={e.event.id} compact item={e} />
                ))}
            </div>
          ) : (
            <EmptyState
              illustration="empty-schedule"
              title={t("console.analytics.overview.noSessions")}
              why={t("console.analytics.overview.noSessionsWhy")}
            />
          )
        ) : null}
      </PageState>
    </Panel>
  );
}

/**
 * Spec 058 E.43: upcoming bookable sessions of a recurring series and how full they're expected
 * to be, from the series' recent bookings. Hidden when there is nothing to forecast.
 */
function SessionFill() {
  const { t } = useI18n();
  const q = useSessionFillForecast();
  const rows = q.data?.sessions ?? [];
  if (!rows.length) return null;
  return (
    <Panel
      bodyClassName="px-0"
      description={t("console.analytics.sessionFill.hint")}
      title={t("console.analytics.sessionFill.title")}
    >
      <SummaryTable
        caption={t("console.analytics.sessionFill.title")}
        className="px-4"
        columns={[
          {
            id: "session",
            header: t("console.analytics.sessionFill.session"),
            cell: (r) => (
              <>
                <span className="font-semibold">{r.title}</span>
                <span className="type-small block text-muted">{formatDateTime(r.startsAt)}</span>
              </>
            ),
          },
          {
            id: "booked",
            header: t("console.analytics.sessionFill.booked"),
            align: "end",
            cell: (r) => (r.capacity === null ? String(r.booked) : `${r.booked} / ${r.capacity}`),
          },
          {
            id: "expected",
            header: t("console.analytics.sessionFill.expected"),
            align: "end",
            cell: (r) =>
              r.fillPercent === null
                ? String(r.expectedBooked)
                : `${r.expectedBooked} (${r.fillPercent}%)`,
          },
          {
            id: "status",
            header: t("console.analytics.sessionFill.status"),
            cell: (r) =>
              r.likelyFull ? (
                <span className="font-semibold text-warning">
                  {t("console.analytics.sessionFill.likelyFull")}
                </span>
              ) : (
                <span className="text-muted">{t("console.analytics.sessionFill.seatsLikely")}</span>
              ),
          },
        ]}
        getRowId={(r) => r.eventId}
        minWidth={520}
        rows={rows.slice(0, 10)}
      />
    </Panel>
  );
}

function Branches() {
  const { o } = useOverviewData();
  return o && o.branches.length > 1 ? <BranchComparison o={o} /> : null;
}

/** The branches side by side; a branch name narrows the whole dashboard to it. */
function BranchComparison({ o }: { o: AnalyticsOverview }) {
  const { t } = useI18n();
  const f = useMetricFormat();
  const { setScope } = useActiveScope();
  const { scopes } = useScopeLevels();
  // A wall is read by the room: no money on it (kiosk-model.ts).
  const kiosk = useIsKiosk();
  const money = o.can.finance && !kiosk;
  return (
    <Panel
      bodyClassName="px-0 pb-0"
      description={t("console.analytics.branches.hint")}
      title={t("console.analytics.branches.title")}
    >
      <SummaryTable
        caption={t("console.analytics.branches.title")}
        rows={o.branches}
        getRowId={(b) => b.branchScopeId}
        columns={[
          {
            id: "branch",
            header: t("console.analytics.branches.branch"),
            cell: (b) => {
              const node = scopes.find((s) => s.id === b.branchScopeId) ?? null;
              return node ? (
                <Button
                  aria-label={t("console.analytics.branches.focus", { name: b.name })}
                  className="h-auto min-h-9 px-0 font-medium"
                  size="sm"
                  variant="ghost"
                  onPress={() => setScope(node.path)}
                >
                  {b.name}
                </Button>
              ) : (
                b.name
              );
            },
          },
          {
            id: "activeAthletes",
            header: t("console.analytics.kpi.activeAthletes"),
            align: "end",
            cell: (b) => f.value(b.activeAthletes),
          },
          {
            id: "attendance30d",
            header: t("console.analytics.kpi.attendance30d"),
            align: "end",
            cell: (b) => f.value(b.attendanceRate, "percent"),
          },
          {
            id: "fill",
            header: t("console.analytics.branches.fill"),
            align: "end",
            cell: (b) => f.value(b.rosterFill, "percent"),
          },
          ...(money
            ? [
                {
                  id: "collected" as const,
                  header: t("console.analytics.kpi.collectedThisMonth"),
                  align: "end" as const,
                  cell: (b: (typeof o.branches)[number]) =>
                    f.value(b.collectedMinor, "money", o.currency),
                },
              ]
            : []),
          ...(money
            ? [
                {
                  id: "overdue" as const,
                  header: t("console.analytics.kpi.overdue"),
                  align: "end" as const,
                  cell: (b: (typeof o.branches)[number]) => (
                    <span className={b.overdueMinor ? "text-danger" : undefined}>
                      {f.value(b.overdueMinor, "money", o.currency)}
                    </span>
                  ),
                },
              ]
            : []),
        ]}
      />
    </Panel>
  );
}
