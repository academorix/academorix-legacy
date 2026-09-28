import type { AttendanceAnalytics } from "@academorix/api";
import {
  useAthleteAttendance,
  useAttendanceAnalytics,
  useReportCatalog,
} from "@academorix/api/react";
import {
  ATTENDANCE_DIMENSIONS,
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

import { ModuleChip } from "../crud";
import { DrawerFacts, DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { formatDate, formatShortDate } from "../format";
import { PageShell, ViewSwitcher } from "../layout";
import { EmptyNote, ErrorNote, Panel, RowsSkeleton, StatTile } from "../ui";
import {
  ChartWithTable,
  ExportButtons,
  Legend,
  PeriodSelect,
  PrintHeader,
  PrintStyles,
  ReportDataTable,
  ReportFilterFields,
  SERIES_COLOR,
  filterCount,
  pct,
  useReportsCan,
} from "./kit";

/*
 * /attendance/analytics (M5): attendance rate, trend, lateness, no-shows and RSVP vs
 * actual — by team, coach, athlete, branch or sport — plus the explainable drop-out risk
 * list. Every figure comes from confirmed registers; a row drills down to the athlete
 * (/attendance/analytics/athletes/:id).
 */

const points = (delta: number | null) =>
  delta === null ? undefined : `${delta >= 0 ? "+" : ""}${delta} pts vs previous period`;

export function AttendanceAnalyticsView() {
  const can = useReportsCan();
  const [params, setParams] = useSearchParams();
  const groupBy = (params.get("by") as AttendanceDimension | null) ?? "team";
  const [filters, setFilters] = useState<ReportFilters>({ period: "4w" });
  const [coach, setCoach] = useState<string | null>(null);
  const [openedAt] = useState(() => new Date().toISOString());
  const catalog = useReportCatalog(can.view);
  const q = useAttendanceAnalytics(
    { ...filters, groupBy, coachStaffId: coach as Id<"staff"> | null },
    can.view,
  );

  if (!can.view)
    return (
      <PageShell title="Attendance analytics" variant="list">
        <EmptyNote title="Your role can't see attendance analytics">
          Ask an owner, admin or branch manager.
        </EmptyNote>
      </PageShell>
    );

  const a = q.data;
  const s = a?.summary;
  const delta =
    s?.rate != null && a?.previous.rate != null
      ? Math.round((s.rate - a.previous.rate) * 100)
      : null;

  return (
    <PageShell
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <ModuleChip module="M5" status="live" />
          <ExportButtons canExport={can.export} input={{ key: "attendance", filters, groupBy }} />
        </div>
      }
      description="Present or late, over confirmed registers. Excused absences never count against anyone."
      filterCount={filterCount(filters) + (coach ? 1 : 0)}
      filters={
        <div className="grid gap-3">
          <ReportFilterFields catalog={catalog.data} value={filters} onChange={setFilters} />
          <label className="grid gap-1 text-sm">
            <span className="type-label text-muted">Coach</span>
            <select
              className="rounded-md border border-border bg-field px-2 py-1.5"
              value={coach ?? ""}
              onChange={(e) => setCoach(e.target.value || null)}
            >
              <option value="">All coaches</option>
              {catalog.data?.options.coaches.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      }
      title="Attendance analytics"
      variant="list"
    >
      <PrintStyles />
      <div className="report-print space-y-6">
        <PrintHeader
          generatedAt={openedAt}
          scope={a ? `${a.range.from} – ${a.range.to}` : ""}
          title="Attendance analytics"
        />
        <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
          <PeriodSelect
            value={filters.period}
            onChange={(period) => setFilters({ ...filters, period })}
          />
          {a ? (
            <p className="type-small text-muted">
              {formatDate(a.range.from)} – {formatDate(a.range.to)} · {s!.sessions} sessions ·{" "}
              {s!.marks} marks
            </p>
          ) : null}
        </div>

        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : !a || !s ? (
          <RowsSkeleton label="Loading attendance" rows={8} />
        ) : (
          <>
            <section
              aria-label="Key figures"
              className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6"
            >
              <StatTile
                detail={points(delta)}
                label="Attendance"
                tone={delta !== null && delta <= -5 ? "warning" : undefined}
                value={pct(s.rate)}
              />
              <StatTile detail={`${s.late} late arrivals`} label="Late" value={pct(s.lateRate)} />
              <StatTile
                detail="Said yes, didn't come"
                label="No-shows"
                tone={s.noShows ? "warning" : undefined}
                value={s.noShows}
              />
              <StatTile
                detail={`${s.rsvpKept} of ${s.rsvpConfirmed} confirmed RSVPs`}
                label="RSVP kept"
                value={pct(s.rsvpAccuracy)}
              />
              <StatTile detail="Came without a yes" label="Walk-ins" value={s.walkIns} />
              <StatTile
                detail="Last 4 weeks vs the 4 before"
                label="Drop-out risk"
                tone={a.risk.length ? "danger" : undefined}
                value={a.risk.length}
              />
            </section>

            <div className="grid gap-4 lg:grid-cols-3">
              <Panel
                className="lg:col-span-2"
                description="Weekly rate, confirmed registers"
                title="Trend"
              >
                <TrendChart a={a} />
              </Panel>
              <Panel description="Every mark in the period" title="Attendance mix">
                <MixChart a={a} />
              </Panel>
            </div>

            <Panel
              action={
                <div className="print:hidden">
                  <ViewSwitcher
                    ariaLabel="Break down by"
                    options={ATTENDANCE_DIMENSIONS}
                    value={groupBy}
                    onChange={(v) => {
                      params.set("by", v);
                      setParams(params, { replace: true });
                    }}
                  />
                </div>
              }
              description="Lowest attendance first — the rows that need a look."
              title="Breakdown"
            >
              {a.groups.length === 0 ? (
                <EmptyNote title="No confirmed registers for these filters" />
              ) : (
                <>
                  {groupBy !== "athlete" ? <GroupChart a={a} /> : null}
                  <div className="mt-4">
                    <ReportDataTable
                      caption={`Attendance by ${groupBy}`}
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
              description="Explainable signals over the last 8 weeks — each point of the score has a reason you can repeat to a family."
              title="Drop-out risk"
            >
              <RiskList risk={a.risk} />
            </Panel>
          </>
        )}
      </div>
    </PageShell>
  );
}

function TrendChart({ a }: { a: AttendanceAnalytics }) {
  const data = a.trend.map((p) => ({
    week: formatShortDate(p.weekStart),
    rate: p.rate === null ? null : Math.round(p.rate * 1000) / 10,
  }));
  return (
    <ChartWithTable
      caption="Weekly attendance rate"
      chart={
        <AreaChart aria-label="Weekly attendance rate" data={data} height={220}>
          <AreaChart.Grid vertical={false} />
          <AreaChart.XAxis dataKey="week" />
          <AreaChart.YAxis domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} width={44} />
          <AreaChart.Area
            connectNulls={false}
            dataKey="rate"
            fill="var(--chart-1)"
            fillOpacity={0.12}
            name="Attendance"
            stroke="var(--chart-1)"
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
          { key: "w", label: "Week of", kind: "text" },
          { key: "r", label: "Attendance", kind: "percent" },
          { key: "m", label: "Marks", kind: "number" },
        ],
        rows: a.trend.map((p) => [formatShortDate(p.weekStart), p.rate, p.marks]),
      }}
    />
  );
}

function MixChart({ a }: { a: AttendanceAnalytics }) {
  const s = a.summary;
  // Present / late on the chart ramp; absent is a state, so it wears the danger token (with
  // its label in the legend); excused is neutral.
  const parts = [
    { name: "Present", value: s.present, color: SERIES_COLOR[0] },
    { name: "Late", value: s.late, color: SERIES_COLOR[2] },
    { name: "Absent", value: s.absent, color: "var(--danger)" },
    { name: "Excused", value: s.excused, color: SERIES_COLOR[3] },
  ];
  if (s.marks === 0) return <EmptyNote title="No marks yet" />;
  return (
    <div>
      <PieChart aria-label="Attendance mix" height={180}>
        <PieChart.Pie
          data={parts}
          dataKey="value"
          innerRadius={48}
          nameKey="name"
          outerRadius={78}
          paddingAngle={2}
          stroke="var(--surface)"
          strokeWidth={2}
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
              <span
                aria-hidden
                className="inline-block size-2.5 rounded-sm"
                style={{ background: p.color }}
              />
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
  const rows = a.groups.slice(0, 14).map((g) => ({
    name: g.label,
    rate: g.summary.rate === null ? 0 : Math.round(g.summary.rate * 1000) / 10,
    noShow: g.summary.noShowRate === null ? 0 : Math.round(g.summary.noShowRate * 1000) / 10,
  }));
  return (
    <>
      <BarChart aria-label="Attendance and no-show rate by group" data={rows} height={240}>
        <BarChart.Grid vertical={false} />
        <BarChart.XAxis dataKey="name" interval={0} tick={{ fontSize: 11 }} />
        <BarChart.YAxis domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} width={44} />
        <BarChart.Bar
          dataKey="rate"
          fill={SERIES_COLOR[0]}
          name="Attendance"
          radius={[4, 4, 0, 0]}
        />
        <BarChart.Bar
          dataKey="noShow"
          fill={SERIES_COLOR[2]}
          name="No-show rate"
          radius={[4, 4, 0, 0]}
        />
        <BarChart.Tooltip
          content={<BarChart.TooltipContent valueFormatter={(v: number | string) => `${v}%`} />}
        />
      </BarChart>
      <Legend
        items={[
          { label: "Attendance", color: SERIES_COLOR[0] },
          { label: "No-show rate (of confirmed RSVPs)", color: SERIES_COLOR[2] },
        ]}
      />
    </>
  );
}

function RiskList({ risk }: { risk: readonly DropoutRisk[] }) {
  if (risk.length === 0) return <EmptyNote title="Nobody is showing drop-out signals" />;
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
                <Chip.Label>{r.level === "high" ? "High risk" : "Watch"}</Chip.Label>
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
              <dt className="text-muted">Before</dt>
              <dd className="type-data">{pct(r.priorRate)}</dd>
            </div>
            <div>
              <dt className="text-muted">Last 4 wks</dt>
              <dd className="type-data">{pct(r.recentRate)}</dd>
            </div>
            <div>
              <dt className="text-muted">Last came</dt>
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
  present: "Present",
  late: "Late",
  absent: "Absent",
  excused: "Excused",
} as const;

export function AthleteAttendanceRoute() {
  const { id } = useParams();
  return (
    <RouteDrawer ariaLabel="Athlete attendance" prev="/attendance/analytics" size="lg">
      <AthleteAttendanceDrawer id={id as Id<"athlete">} />
    </RouteDrawer>
  );
}

function AthleteAttendanceDrawer({ id }: { id: Id<"athlete"> }) {
  const [period, setPeriod] = useState<ReportFilters["period"]>("12w");
  const q = useAthleteAttendance(id, { period });
  if (q.isPending)
    return (
      <ResourceDrawer title="Attendance">
        <RowsSkeleton label="Loading attendance" />
      </ResourceDrawer>
    );
  if (q.isError)
    return (
      <ResourceDrawer title="Attendance">
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  const d = q.data;
  return (
    <ResourceDrawer
      meta={
        d.risk ? (
          <Chip color={d.risk.level === "high" ? "danger" : "warning"} size="sm" variant="soft">
            <Chip.Label>{d.risk.level === "high" ? "High drop-out risk" : "Watch"}</Chip.Label>
          </Chip>
        ) : null
      }
      subtitle={d.teams.join(" · ") || "No current team"}
      title={d.athlete.name}
    >
      <div className="space-y-6">
        <PeriodSelect value={period} onChange={setPeriod} />
        <DrawerFacts
          items={[
            { label: "Attendance", value: pct(d.summary.rate) },
            { label: "Sessions", value: d.summary.sessions },
            { label: "Current streak", value: `${d.streaks.current} in a row` },
            { label: "Longest streak", value: d.streaks.longest },
            { label: "Missed in a row", value: d.streaks.missedInARow },
            { label: "Late", value: `${d.summary.late} (${pct(d.summary.lateRate)})` },
            { label: "No-shows", value: d.summary.noShows },
            { label: "RSVP kept", value: pct(d.summary.rsvpAccuracy) },
          ]}
        />
        {d.risk ? (
          <DrawerSection title="Why they're flagged">
            <ul className="type-small list-disc space-y-1 ps-5">
              {d.risk.reasons.map((r) => (
                <li key={r.signal}>{r.text}</li>
              ))}
            </ul>
          </DrawerSection>
        ) : null}
        <DrawerSection title="Weekly rate">
          <AreaChart
            aria-label={`${d.athlete.name}'s weekly attendance`}
            data={d.trend.map((p) => ({
              week: formatShortDate(p.weekStart),
              rate: p.rate === null ? null : Math.round(p.rate * 100),
            }))}
            height={160}
          >
            <AreaChart.Grid vertical={false} />
            <AreaChart.XAxis dataKey="week" />
            <AreaChart.YAxis domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} width={40} />
            <AreaChart.Area
              dataKey="rate"
              fill="var(--chart-1)"
              fillOpacity={0.12}
              name="Attendance"
              stroke="var(--chart-1)"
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
        <DrawerSection title="Sessions">
          <ReportDataTable
            caption="Sessions"
            table={{
              currency: null,
              columns: [
                { key: "s", label: "Session", kind: "text" },
                { key: "d", label: "Date", kind: "text" },
                { key: "r", label: "RSVP", kind: "text" },
                { key: "a", label: "Register", kind: "text" },
              ],
              rows: d.sessions.map((x) => [
                `${x.title} · ${x.teamName}`,
                formatShortDate(x.startsAt.slice(0, 10)),
                x.rsvp ?? "—",
                STATUS_LABEL[x.status],
              ]),
            }}
          />
          <p className="type-small mt-2 text-muted">
            <Link
              className="text-link underline-offset-4 hover:underline"
              to={`/athletes/${d.athlete.id}`}
            >
              Open the athlete profile
            </Link>
          </p>
        </DrawerSection>
      </div>
    </ResourceDrawer>
  );
}
