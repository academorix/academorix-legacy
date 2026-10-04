import type { AnalyticsOverview } from "@academorix/api";
import { useAnalyticsOverview } from "@academorix/api/react";
import { useActiveScope, useScopeLevels } from "@academorix/tenancy";
import { Button, Table } from "@heroui/react";
import { Link } from "react-router";

import { useI18n } from "@/lib/i18n";
import { pathEnabled } from "@/lib/modules";

import { SummariseChip, useAssistantContext } from "../assistant";
import { EventRow } from "../event-row";
import { formatWeekday } from "../format";
import { useOverview } from "../refine";
import { OnboardingResumeCard } from "@/components/onboarding/resume-card";

import { OnboardingChecklist } from "../onboarding/onboarding-checklist";
import { EmptyNote, ErrorNote, PageHeader, Panel, RowsSkeleton } from "../ui";
import { ChartCard } from "./chart-card";
import { BarsChart, TrendChart } from "./charts";
import { useMetricFormat } from "./format";
import { KpiStrip, KpiStripSkeleton } from "./kpi-strip";
import { MetricKpi } from "./metric-kpi";
import { useAnalyticsScope } from "./scope";

/*
 * Home for owners, admins and branch managers: one KPI strip, three trends (attendance
 * 12 weeks, revenue 6 months, the enrolment funnel), then the branches side by side. The
 * header scope switcher narrows it to one branch; money needs `reports.finance` (a branch
 * manager sees the rest). Every tile and chart opens the report behind it.
 */

const link = "type-small text-link underline-offset-4 hover:underline";

export function AcademyDashboard() {
  const { t, format } = useI18n();
  const f = useMetricFormat();
  const scope = useAnalyticsScope();
  const q = useAnalyticsOverview(scope);
  const overview = useOverview();
  useAssistantContext({ kind: "dashboard", recordId: null, label: "Academy overview" });
  const o = q.data;
  const k = o?.kpis;
  const month = (ym: string) => format.date(`${ym}-15`, { month: "short" });
  const week = (d: string) => format.date(d, { day: "numeric", month: "short" });

  const weekly = (o?.attendanceWeekly ?? []).map((p) => ({
    week: week(p.weekStart),
    rate: p.rate,
  }));
  const firstRate = o?.attendanceWeekly.find((p) => p.rate !== null)?.rate ?? null;
  const lastRate =
    [...(o?.attendanceWeekly ?? [])].reverse().find((p) => p.rate !== null)?.rate ?? null;
  const revenue = (o?.revenueMonthly ?? []).map((m) => ({
    month: month(m.month),
    invoiced: m.invoicedMinor,
    collected: m.collectedMinor,
  }));
  const funnel = (o?.funnel?.steps ?? []).map((s) => ({ step: s.label, reached: s.reached }));

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <>
            <SummariseChip prompt="Summarise this week at the academy" />
            {pathEnabled("/reports") ? (
              <Link className={link} to="/reports">
                {t("console.analytics.reportsLink")}
              </Link>
            ) : null}
          </>
        }
        description={
          o ? `${formatWeekday(new Date())} · ${o.scopeLabel}` : formatWeekday(new Date())
        }
        title={t("console.analytics.overview.title")}
      />

      {/* First-run setup for a self-served academy (hidden for the demo academy). */}
      <OnboardingChecklist />
      {/* A journey left with "Finish later" (spec 045). */}
      <OnboardingResumeCard />

      {q.isError ? (
        <Panel title={t("console.analytics.overview.kpis")}>
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </Panel>
      ) : !o || !k ? (
        <KpiStripSkeleton count={6} label={t("console.analytics.overview.kpis")} />
      ) : (
        <KpiStrip label={t("console.analytics.overview.kpis")}>
          <MetricKpi
            comparison={t("console.analytics.vs30dAgo")}
            href="/athletes"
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
          {k.collectedThisMonth ? (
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
          {k.overdue ? (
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
          <MetricKpi
            comparison={t("console.analytics.vsPrev6m")}
            href="/reports/retention"
            kind="percent"
            label={t("console.analytics.kpi.retention")}
            previous={k.retention.previous}
            value={k.retention.value}
          />
        </KpiStrip>
      )}

      <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
        <ChartCard
          className="lg:col-span-2"
          description={t("console.analytics.overview.attendanceHint")}
          error={q.error}
          href="/attendance/analytics"
          isEmpty={!!o && firstRate === null}
          isLoading={!o}
          summary={t("console.analytics.overview.attendanceSummary", {
            from: f.value(firstRate, "percent"),
            to: f.value(lastRate, "percent"),
          })}
          title={t("console.analytics.overview.attendance12w")}
          onRetry={() => void q.refetch()}
        >
          <TrendChart
            data={weekly}
            kind="percent"
            series={[{ key: "rate", label: t("console.analytics.series.attendance") }]}
            x="week"
          />
        </ChartCard>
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
      </div>

      <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
        {!o || o.revenueMonthly ? (
          <ChartCard
            className="lg:col-span-2"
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
                ? t("console.analytics.overview.revenueSummary", {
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
            title={t("console.analytics.overview.revenue6m")}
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
        ) : null}
        <Panel
          action={
            <Link className={link} to="/schedule">
              {t("console.analytics.overview.schedule")}
            </Link>
          }
          bodyClassName="pb-2"
          className={o && !o.revenueMonthly ? "lg:col-span-3" : undefined}
          title={t("console.analytics.overview.today")}
        >
          {overview.isError ? (
            <ErrorNote error={overview.error} onRetry={() => void overview.refetch()} />
          ) : !overview.data ? (
            <RowsSkeleton rows={3} />
          ) : overview.data.today.length ? (
            <div className="divide-y divide-separator">
              {[...overview.data.today]
                .sort((a, b) => a.event.startsAt.localeCompare(b.event.startsAt))
                .slice(0, 6)
                .map((e) => (
                  <EventRow key={e.event.id} compact item={e} />
                ))}
            </div>
          ) : (
            <EmptyNote
              illustration="empty-schedule"
              title={t("console.analytics.overview.noSessions")}
            />
          )}
        </Panel>
      </div>

      {o && o.branches.length > 1 ? <BranchComparison o={o} /> : null}
    </div>
  );
}

/** The branches side by side; a branch name narrows the whole dashboard to it. */
function BranchComparison({ o }: { o: AnalyticsOverview }) {
  const { t } = useI18n();
  const f = useMetricFormat();
  const { setScope } = useActiveScope();
  const { scopes } = useScopeLevels();
  const money = o.can.finance;
  return (
    <Panel
      bodyClassName="px-0 pb-0"
      description={t("console.analytics.branches.hint")}
      title={t("console.analytics.branches.title")}
    >
      <Table variant="secondary">
        <Table.ScrollContainer>
          <Table.Content
            aria-label={t("console.analytics.branches.title")}
            className="min-w-[560px]"
          >
            <Table.Header>
              <Table.Column isRowHeader>{t("console.analytics.branches.branch")}</Table.Column>
              <Table.Column className="text-end">
                {t("console.analytics.kpi.activeAthletes")}
              </Table.Column>
              <Table.Column className="text-end">
                {t("console.analytics.kpi.attendance30d")}
              </Table.Column>
              <Table.Column className="text-end">
                {t("console.analytics.branches.fill")}
              </Table.Column>
              {money ? (
                <Table.Column className="text-end">
                  {t("console.analytics.kpi.collectedThisMonth")}
                </Table.Column>
              ) : null}
              {money ? (
                <Table.Column className="text-end">
                  {t("console.analytics.kpi.overdue")}
                </Table.Column>
              ) : null}
            </Table.Header>
            <Table.Body>
              {o.branches.map((b) => {
                const node = scopes.find((s) => s.id === b.branchScopeId) ?? null;
                return (
                  <Table.Row key={b.branchScopeId} id={b.branchScopeId}>
                    <Table.Cell>
                      {node ? (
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
                      )}
                    </Table.Cell>
                    <Table.Cell className="type-data text-end">
                      {f.value(b.activeAthletes)}
                    </Table.Cell>
                    <Table.Cell className="type-data text-end">
                      {f.value(b.attendanceRate, "percent")}
                    </Table.Cell>
                    <Table.Cell className="type-data text-end">
                      {f.value(b.rosterFill, "percent")}
                    </Table.Cell>
                    {money ? (
                      <Table.Cell className="type-data text-end">
                        {f.value(b.collectedMinor, "money", o.currency)}
                      </Table.Cell>
                    ) : null}
                    {money ? (
                      <Table.Cell
                        className={
                          b.overdueMinor ? "type-data text-end text-danger" : "type-data text-end"
                        }
                      >
                        {f.value(b.overdueMinor, "money", o.currency)}
                      </Table.Cell>
                    ) : null}
                  </Table.Row>
                );
              })}
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
      </Table>
    </Panel>
  );
}
