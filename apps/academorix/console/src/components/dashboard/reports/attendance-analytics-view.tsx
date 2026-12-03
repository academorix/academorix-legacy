import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import { useT } from "@/components/i18n/i18n";
import type { AthleteAttendanceSession, AttendanceAnalytics } from "@academorix/api";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import {
  useAthleteAttendance,
  useAttendanceAnalytics,
  useFlag,
  useReportCatalog,
} from "@academorix/api/react";
import {
  ATTENDANCE_DIMENSIONS,
  PERSON_DIMENSIONS,
  REPORT_EXPORT_GUARD_FLAG,
  type AttendanceDimension,
  type DropoutRisk,
  type Id,
  type ReportFilters,
} from "@academorix/domain";
import { AreaChart } from "@heroui-pro/react/area-chart";
import { BarChart } from "@heroui-pro/react/bar-chart";
import { PieChart } from "@heroui-pro/react/pie-chart";
import { Chip } from "@heroui/react";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import { KpiStrip, MetricKpi } from "../analytics";
import { ModuleChip } from "../crud";
import { DrawerFacts, DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { formatDate, formatShortDate } from "../format";
import { PageShell, ViewSwitcher } from "../layout";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import {
  ChartWithTable,
  ExportButtons,
  Legend,
  PeriodSelect,
  PrintHeader,
  PrintStyles,
  ReportDataTable,
  ReportFilterFields,
  filterCount,
  pct,
  useReportsCan,
} from "./kit";
import { EntityCombobox } from "../pickers";
import { ReportTooMuchData } from "./export-reason-dialog";
import { riskNamesInPrint, tooManyRowsOf } from "./export-reason-model";
import { Mark } from "@/components/platform/mark";

/*
 * Chart colours of the approved boards (brand.css: --mark, --series-2, --series-3). The
 * theme's own series tokens fall back to the chart ramp until they are defined, so a neutral
 * accent can never turn a series black. Series 1 is the brand's readable mark.
 */
const SERIES_1 = "var(--mark)";
const SERIES_2 = "var(--series-2, var(--chart-2))";
const SERIES_3 = "var(--series-3, var(--chart-3))";

/** Charts draw in place (no grow-in) for people who ask for reduced motion (ui.md 5g.11). */
function useAnimate() {
  const [animate] = useState(
    () =>
      typeof window === "undefined" ||
      !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  );
  return animate;
}

/*
 * /attendance/analytics (M5): attendance rate, trend, lateness, no-shows and RSVP vs
 * actual — by team, coach, athlete, branch or sport — plus the explainable drop-out risk
 * list. Every figure comes from confirmed registers; a row drills down to the athlete
 * (/attendance/analytics/athletes/:id).
 */

export function AttendanceAnalyticsView() {
  const t = useT();
  const can = useReportsCan();
  const [params, setParams] = useSearchParams();
  const groupBy = (params.get("by") as AttendanceDimension | null) ?? "team";
  const [filters, setFilters] = useState<ReportFilters>({ period: "4w" });
  const [coach, setCoach] = useState<string | null>(null);
  const [openedAt] = useState(() => new Date().toISOString());
  // ACA-3228: while the guard is on, the named drop-out risk list stays out of Print / save as PDF
  // (and the browser's own print), whatever the grouping; the key figures still print its count.
  const riskInPrint = riskNamesInPrint(useFlag(REPORT_EXPORT_GUARD_FLAG));
  const catalog = useReportCatalog(can.view);
  const q = useAttendanceAnalytics(
    { ...filters, groupBy, coachStaffId: coach as Id<"staff"> | null },
    can.view,
  );

  if (!can.view)
    return (
      <PageShell title={t("console.ops.reports.chart.attendanceLink")} variant="list">
        <EmptyState
          title={t("console.reports.attendanceAnalytics.yourRoleCanTSee")}
          why={t("console.reports.attendanceAnalytics.askAnOwnerAdminOr")}
        />
      </PageShell>
    );

  const a = q.data;
  const s = a?.summary;
  // ACA-3228: past the server's 10,000-row stop, "This would be N rows" replaces the page's figures.
  const tooMuch = tooManyRowsOf(q.error);

  return (
    <PageShell
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <ModuleChip module="M5" status="live" />
          <ExportButtons
            canExport={can.export}
            input={{ key: "attendance", filters, groupBy }}
            report={t("console.ops.reports.chart.attendanceLink")}
            rows={a?.table.rows.length}
            scope={a ? `${a.range.from} – ${a.range.to}` : undefined}
          />
        </div>
      }
      description={t("console.reports.attendanceAnalytics.presentOrLateOverConfirmed")}
      filterCount={filterCount(filters) + (coach ? 1 : 0)}
      filters={
        <div className="grid gap-3">
          <ReportFilterFields catalog={catalog.data} value={filters} onChange={setFilters} />
          <EntityCombobox
            label={t("console.shell.role.coach")}
            options={[
              { id: "all", label: t("console.enrollment.privateSessions.allCoaches") },
              ...(catalog.data?.options.coaches ?? []).map((c) => ({ id: c.id, label: c.label })),
            ]}
            placeholder={t("console.enrollment.privateSessions.allCoaches")}
            value={coach ?? "all"}
            onChange={(k) => setCoach(k && k !== "all" ? k : null)}
          />
        </div>
      }
      title={t("console.ops.reports.chart.attendanceLink")}
      variant="list"
    >
      <PrintStyles />
      <div className="report-print space-y-6">
        <PrintHeader
          generatedAt={openedAt}
          scope={a ? `${a.range.from} – ${a.range.to}` : ""}
          title={t("console.ops.reports.chart.attendanceLink")}
        />
        <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
          <PeriodSelect
            value={filters.period}
            onChange={(period) => setFilters({ ...filters, period })}
          />
          {a ? (
            <p className="type-small text-muted">
              {formatDate(a.range.from)} – {formatDate(a.range.to)} ·{" "}
              {t("console.reports.attendanceAnalytics.rangeCounts", {
                sessions: s!.sessions,
                marks: s!.marks,
              })}
            </p>
          ) : null}
        </div>

        {tooMuch ? (
          <ReportTooMuchData
            limit={tooMuch.limit}
            rows={tooMuch.rows}
            onGroupByTeam={
              PERSON_DIMENSIONS.some((d) => d === groupBy)
                ? () => {
                    params.set("by", "team");
                    setParams(params, { replace: true });
                  }
                : undefined
            }
          />
        ) : null}
        <PageState
          error={tooMuch ? null : q.error}
          isPending={!tooMuch && (!a || !s)}
          label={t("console.common.loading.attendance")}
          onRetry={() => void q.refetch()}
          rows={8}
        >
          {a && s ? (
            <>
              <KpiStrip label={t("console.ops.reports.view.keyFigures")}>
                <MetricKpi
                  kind="percent"
                  label={t("console.matches.col.attendance")}
                  previous={a.previous.rate}
                  value={s.rate}
                />
                <MetricKpi
                  detail={t("console.reports.attendanceAnalytics.lateArrivals", { count: s.late })}
                  kind="percent"
                  label={t("console.athletes.attendance.late")}
                  value={s.lateRate}
                />
                <MetricKpi
                  detail={t("console.reports.attendanceAnalytics.saidYes")}
                  label={t("console.reports.attendanceAnalytics.noShows")}
                  tone={s.noShows ? "warning" : undefined}
                  value={s.noShows}
                />
                <MetricKpi
                  detail={t("console.reports.attendanceAnalytics.rsvpDetail", {
                    kept: s.rsvpKept,
                    confirmed: s.rsvpConfirmed,
                  })}
                  kind="percent"
                  label={t("console.reports.attendanceAnalytics.rsvpKept")}
                  value={s.rsvpAccuracy}
                />
                <MetricKpi
                  detail={t("console.reports.attendanceAnalytics.cameWithoutYes")}
                  label={t("console.reports.attendanceAnalytics.walkIns")}
                  value={s.walkIns}
                />
                <MetricKpi
                  detail={t("console.reports.attendanceAnalytics.fourWeeks")}
                  label={t("console.reports.attendanceAnalytics.dropOutRisk")}
                  tone={a.risk.length ? "danger" : undefined}
                  value={a.risk.length}
                />
              </KpiStrip>

              <div className="grid gap-4 lg:grid-cols-3">
                <Panel
                  className="lg:col-span-2"
                  description={t(
                    "console.reports.attendanceAnalytics.weeklyRateConfirmedRegisters",
                  )}
                  title={t("console.reports.attendanceAnalytics.trend")}
                >
                  <TrendChart a={a} />
                </Panel>
                <Panel
                  description={t("console.reports.attendanceAnalytics.everyMarkInThePeriod")}
                  title={t("console.reports.attendanceAnalytics.attendanceMix")}
                >
                  <MixChart a={a} />
                </Panel>
              </div>

              <Panel
                action={
                  <div className="print:hidden">
                    <ViewSwitcher
                      ariaLabel={t("console.reports.attendanceAnalytics.breakDownBy")}
                      options={ATTENDANCE_DIMENSIONS}
                      value={groupBy}
                      onChange={(v) => {
                        params.set("by", v);
                        setParams(params, { replace: true });
                      }}
                    />
                  </div>
                }
                description={t("console.reports.attendanceAnalytics.lowestAttendanceFirstTheRows")}
                title={t("console.reports.attendanceAnalytics.breakdown")}
              >
                {a.groups.length === 0 ? (
                  <EmptyState
                    illustration="attendance"
                    title={t("console.reports.attendanceAnalytics.noConfirmedRegistersForThese")}
                    why={t("console.reports.attendanceAnalytics.noConfirmedRegistersWhy")}
                  />
                ) : (
                  <>
                    {groupBy !== "athlete" ? <GroupChart a={a} /> : null}
                    <div className="mt-4">
                      <ReportDataTable
                        caption={t("console.reports.attendance.attendanceBy", { group: groupBy })}
                        rowHref={
                          groupBy === "athlete"
                            ? (i) => `/attendance/analytics/athletes/${a.groups[i]!.key}`
                            : undefined
                        }
                        rowKeys={a.groups.map((g) => g.key)}
                        table={a.table}
                      />
                    </div>
                  </>
                )}
              </Panel>

              <Panel
                className={riskInPrint ? undefined : "print:hidden"}
                description={t("console.reports.attendanceAnalytics.explainableSignalsOverTheLast")}
                title={t("console.reports.attendanceAnalytics.dropOutRisk")}
              >
                <RiskList risk={a.risk} />
              </Panel>
            </>
          ) : null}
        </PageState>
      </div>
    </PageShell>
  );
}

function TrendChart({ a }: { a: AttendanceAnalytics }) {
  const t = useT();
  const animate = useAnimate();
  const data = a.trend.map((p) => ({
    week: formatShortDate(p.weekStart),
    rate: p.rate === null ? null : Math.round(p.rate * 1000) / 10,
  }));
  return (
    <ChartWithTable
      caption={t("console.reports.attendanceAnalytics.weeklyAttendanceRate")}
      chart={
        <AreaChart
          aria-label={t("console.reports.attendanceAnalytics.weeklyAttendanceRate")}
          data={data}
          height={220}
        >
          <AreaChart.Grid stroke="var(--separator)" vertical={false} />
          <AreaChart.XAxis dataKey="week" />
          <AreaChart.YAxis domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} width={44} />
          <AreaChart.Area
            connectNulls={false}
            dataKey="rate"
            fill={SERIES_1}
            fillOpacity={0.16}
            isAnimationActive={animate}
            name={t("console.matches.col.attendance")}
            stroke={SERIES_1}
            strokeWidth={2}
            type="monotone"
          />
          <AreaChart.Tooltip
            content={<AreaChart.TooltipContent valueFormatter={(v: number | string) => `${v}%`} />}
          />
        </AreaChart>
      }
      table={{
        currency: null,
        columns: [
          { key: "w", label: t("console.reports.attendanceAnalytics.weekOf"), kind: "text" },
          { key: "r", label: t("console.matches.col.attendance"), kind: "percent" },
          { key: "m", label: t("console.reports.attendanceAnalytics.marks"), kind: "number" },
        ],
        rows: a.trend.map((p) => [formatShortDate(p.weekStart), p.rate, p.marks]),
      }}
    />
  );
}

function MixChart({ a }: { a: AttendanceAnalytics }) {
  const t = useT();
  const animate = useAnimate();
  const s = a.summary;
  // The board's series: present = mark, late = series 2, excused = series 3. Absent is a
  // state, so it keeps the danger token (worded in the legend, never colour alone).
  const parts = [
    { name: t(STATUS_LABEL.present), value: s.present, color: SERIES_1 },
    { name: t(STATUS_LABEL.late), value: s.late, color: SERIES_2 },
    { name: t(STATUS_LABEL.absent), value: s.absent, color: "var(--danger)" },
    { name: t(STATUS_LABEL.excused), value: s.excused, color: SERIES_3 },
  ];
  if (s.marks === 0)
    return (
      <EmptyState
        illustration="attendance"
        title={t("console.reports.attendanceAnalytics.noMarksYet")}
        why={t("console.reports.attendanceAnalytics.noMarksYetWhy")}
      />
    );
  return (
    <div>
      <PieChart aria-label={t("console.reports.attendanceAnalytics.attendanceMix")} height={180}>
        {/* The track ring under the segments (board .arc.k0): a full ring in surface-tertiary. */}
        <PieChart.Pie
          data={[{ name: "track", value: 1 }]}
          dataKey="value"
          fill="var(--surface-tertiary)"
          innerRadius="64%"
          isAnimationActive={false}
          outerRadius="90%"
          stroke="none"
          tooltipType="none"
        />
        {/* Flush arcs, ring thickness 14/120 of the diameter like the board's r 42, stroke 14. */}
        <PieChart.Pie
          data={parts}
          dataKey="value"
          innerRadius="64%"
          isAnimationActive={animate}
          nameKey="name"
          outerRadius="90%"
          stroke="none"
        >
          {parts.map((p) => (
            <PieChart.Cell key={p.name} fill={p.color} />
          ))}
        </PieChart.Pie>
        <PieChart.Tooltip content={<PieChart.TooltipContent />} />
      </PieChart>
      <ul className="type-small mt-2 grid grid-cols-2 gap-1.5">
        {parts.map((p) => (
          <li key={p.name} className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-muted">
              <Mark className="inline-block size-2.5" style={{ background: p.color }} />
              {p.name}
            </span>
            <span className="type-data">
              {p.value} · {pct(s.marks ? p.value / s.marks : null)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function GroupChart({ a }: { a: AttendanceAnalytics }) {
  const t = useT();
  const animate = useAnimate();
  const rows = a.groups.slice(0, 14).map((g) => ({
    name: g.label,
    rate: g.summary.rate === null ? 0 : Math.round(g.summary.rate * 1000) / 10,
    noShow: g.summary.noShowRate === null ? 0 : Math.round(g.summary.noShowRate * 1000) / 10,
  }));
  return (
    <>
      <BarChart
        aria-label={t("console.reports.attendanceAnalytics.attendanceAndNoShowRate")}
        data={rows}
        height={240}
      >
        <BarChart.Grid stroke="var(--separator)" vertical={false} />
        <BarChart.XAxis dataKey="name" interval={0} tick={{ fontSize: 11 }} />
        <BarChart.YAxis domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} width={44} />
        <BarChart.Bar
          barSize={16}
          dataKey="rate"
          fill={SERIES_1}
          isAnimationActive={animate}
          name={t("console.matches.col.attendance")}
          radius={0}
        />
        <BarChart.Bar
          barSize={16}
          dataKey="noShow"
          fill={SERIES_2}
          isAnimationActive={animate}
          name={t("console.reports.attendanceAnalytics.noShowRateOfConfirmed")}
          radius={0}
        />
        <BarChart.Tooltip
          content={<BarChart.TooltipContent valueFormatter={(v: number | string) => `${v}%`} />}
        />
      </BarChart>
      <Legend
        items={[
          { label: t("console.matches.col.attendance"), color: SERIES_1 },
          {
            label: t("console.reports.attendanceAnalytics.noShowRateOfConfirmed"),
            color: SERIES_2,
          },
        ]}
      />
    </>
  );
}

function RiskList({ risk }: { risk: readonly DropoutRisk[] }) {
  const t = useT();
  if (risk.length === 0)
    return (
      <EmptyState
        title={t("console.reports.attendanceAnalytics.nobodyIsShowingDropOut")}
        why={t("console.reports.attendanceAnalytics.nobodyIsShowingDropOutWhy")}
      />
    );
  return (
    <ul className="divide-y divide-separator">
      {risk.map((r) => (
        <li key={r.athlete.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                className="font-semibold text-link underline-offset-4 hover:underline"
                to={`/attendance/analytics/athletes/${r.athlete.id}`}
              >
                {r.athlete.name}
              </Link>
              {r.team ? <span className="type-small text-muted">{r.team.name}</span> : null}
              <Chip color={r.level === "high" ? "danger" : "warning"} size="sm" variant="soft">
                <Chip.Label>
                  {r.level === "high"
                    ? t("console.reports.attendanceAnalytics.highRisk")
                    : t("console.reports.attendanceAnalytics.watch")}
                </Chip.Label>
              </Chip>
            </div>
            <ul className="type-small list-disc ps-5 text-foreground">
              {r.reasons.map((x) => (
                <li key={x.signal}>{x.text}</li>
              ))}
            </ul>
          </div>
          <dl className="type-small grid grid-cols-3 gap-4 text-end">
            <div>
              <dt className="text-muted">{t("console.finance.audit.event.before")}</dt>
              <dd className="type-data">{pct(r.priorRate)}</dd>
            </div>
            <div>
              <dt className="text-muted">{t("console.reports.attendanceAnalytics.last4Wks")}</dt>
              <dd className="type-data">{pct(r.recentRate)}</dd>
            </div>
            <div>
              <dt className="text-muted">{t("console.reports.attendanceAnalytics.lastCame")}</dt>
              <dd className="type-data">
                {r.lastAttendedAt ? formatShortDate(r.lastAttendedAt.slice(0, 10)) : "—"}
              </dd>
            </div>
          </dl>
        </li>
      ))}
    </ul>
  );
}

// --- drill-down: one athlete ---------------------------------------------------------------

const STATUS_LABEL = {
  present: "console.athletes.attendance.present",
  late: "console.athletes.attendance.late",
  absent: "console.athletes.attendance.absent",
  excused: "console.athletes.attendance.excused",
} as const satisfies Record<AthleteAttendanceSession["status"], AcademorixMessageKey>;

const RSVP_LABEL = {
  pending: "console.reports.attendanceAnalytics.rsvp.pending",
  confirmed: "console.reports.attendanceAnalytics.rsvp.confirmed",
  declined: "console.reports.attendanceAnalytics.rsvp.declined",
  cancelled: "console.reports.attendanceAnalytics.rsvp.cancelled",
} as const satisfies Record<NonNullable<AthleteAttendanceSession["rsvp"]>, AcademorixMessageKey>;

export function AthleteAttendanceRoute() {
  const t = useT();
  const { id } = useParams();
  return (
    <RouteDrawer
      kind="athlete-attendance"
      ariaLabel={t("console.reports.attendanceAnalytics.athleteAttendance")}
      prev="/attendance/analytics"
      size="lg"
    >
      <AthleteAttendanceDrawer id={id as Id<"athlete">} />
    </RouteDrawer>
  );
}

function AthleteAttendanceDrawer({ id }: { id: Id<"athlete"> }) {
  const t = useT();
  const animate = useAnimate();
  const [period, setPeriod] = useState<ReportFilters["period"]>("12w");
  const q = useAthleteAttendance(id, { period });
  if (q.isPending)
    return (
      <ResourceDrawer title={t("console.matches.col.attendance")}>
        <RowsSkeleton label={t("console.common.loading.attendance")} />
      </ResourceDrawer>
    );
  if (q.isError)
    return (
      <ResourceDrawer title={t("console.matches.col.attendance")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  const d = q.data;
  return (
    <ResourceDrawer
      meta={
        d.risk ? (
          <Chip color={d.risk.level === "high" ? "danger" : "warning"} size="sm" variant="soft">
            <Chip.Label>
              {d.risk.level === "high"
                ? t("console.reports.attendanceAnalytics.highDropOut")
                : t("console.reports.attendanceAnalytics.watch")}
            </Chip.Label>
          </Chip>
        ) : null
      }
      subtitle={d.teams.join(" · ") || t("console.reports.attendanceAnalytics.noCurrentTeam")}
      title={d.athlete.name}
    >
      <div className="space-y-6">
        <PeriodSelect value={period} onChange={setPeriod} />
        <DrawerFacts
          items={[
            { label: t("console.matches.col.attendance"), value: pct(d.summary.rate) },
            { label: t("console.care.safety.emergency.stepSessions"), value: d.summary.sessions },
            {
              label: t("console.reports.attendanceAnalytics.currentStreak"),
              value: t("console.reports.attendanceAnalytics.inARow", {
                count: d.streaks.current,
              }),
            },
            {
              label: t("console.reports.attendanceAnalytics.longestStreak"),
              value: d.streaks.longest,
            },
            {
              label: t("console.reports.attendanceAnalytics.missedInARow"),
              value: d.streaks.missedInARow,
            },
            {
              label: t("console.athletes.attendance.late"),
              value: `${d.summary.late} (${pct(d.summary.lateRate)})`,
            },
            { label: t("console.reports.attendanceAnalytics.noShows"), value: d.summary.noShows },
            {
              label: t("console.reports.attendanceAnalytics.rsvpKept"),
              value: pct(d.summary.rsvpAccuracy),
            },
          ]}
        />
        {d.risk ? (
          <DrawerSection title={t("console.reports.attendanceAnalytics.whyTheyReFlagged")}>
            <ul className="type-small list-disc space-y-1 ps-5">
              {d.risk.reasons.map((r) => (
                <li key={r.signal}>{r.text}</li>
              ))}
            </ul>
          </DrawerSection>
        ) : null}
        <DrawerSection title={t("console.reports.attendanceAnalytics.weeklyRate")}>
          <AreaChart
            aria-label={t("console.reports.attendanceAnalytics.weeklyAttendanceOf", {
              name: d.athlete.name,
            })}
            data={d.trend.map((p) => ({
              week: formatShortDate(p.weekStart),
              rate: p.rate === null ? null : Math.round(p.rate * 100),
            }))}
            height={160}
          >
            <AreaChart.Grid stroke="var(--separator)" vertical={false} />
            <AreaChart.XAxis dataKey="week" />
            <AreaChart.YAxis domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} width={40} />
            <AreaChart.Area
              dataKey="rate"
              fill={SERIES_1}
              fillOpacity={0.16}
              isAnimationActive={animate}
              name={t("console.matches.col.attendance")}
              stroke={SERIES_1}
              strokeWidth={2}
              type="monotone"
            />
            <AreaChart.Tooltip
              content={
                <AreaChart.TooltipContent valueFormatter={(v: number | string) => `${v}%`} />
              }
            />
          </AreaChart>
        </DrawerSection>
        <DrawerSection title={t("console.care.safety.emergency.stepSessions")}>
          <ReportDataTable
            caption={t("console.care.safety.emergency.stepSessions")}
            table={{
              currency: null,
              columns: [
                { key: "s", label: t("console.development.performance.colSession"), kind: "text" },
                { key: "d", label: t("console.matches.col.date"), kind: "text" },
                { key: "r", label: t("console.ops.schedule.newFlow.rsvp"), kind: "text" },
                {
                  key: "a",
                  label: t("console.reports.attendanceAnalytics.register"),
                  kind: "text",
                },
              ],
              rows: d.sessions.map((x) => [
                `${x.title} · ${x.teamName}`,
                formatShortDate(x.startsAt.slice(0, 10)),
                x.rsvp ? t(RSVP_LABEL[x.rsvp]) : "—",
                t(STATUS_LABEL[x.status]),
              ]),
            }}
          />
          <p className="type-small mt-2 text-muted">
            <Link
              className="text-link underline-offset-4 hover:underline"
              to={`/people/athletes/${d.athlete.id}`}
            >
              {t("console.reports.attendanceAnalytics.openTheAthleteProfile")}
            </Link>
          </p>
        </DrawerSection>
      </div>
    </ResourceDrawer>
  );
}
