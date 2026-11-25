import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import type { EventSummary } from "@academorix/api";
import type { DashboardWidgetInstance } from "@academorix/domain";
import {
  useAttendanceStats,
  useCoachToday,
  useDevelopmentStats,
  useFixtures,
  useTestSessions,
} from "@academorix/api/react";
import { ShieldExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { useConsoleSession } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";

import { GetAppsCard } from "@/components/dashboard/apps/get-apps";
import { useAssistantContext } from "./assistant";
import { EventRow } from "./event-row";
import { formatShortDate, formatWeekday } from "./format";
import { moduleOn } from "@/lib/config";
import { RaiseConcernDrawer } from "./safety/raise-concern-drawer";
import { AttendanceRegisterDrawer } from "./schedule/attendance-register-drawer";
import {
  BarsChart,
  ChartCard,
  KpiStrip,
  KpiStripSkeleton,
  MetricKpi,
  useMetricFormat,
} from "./analytics";
import { OnboardingResumeCard } from "@/components/onboarding/resume-card";

import { DashboardStudio, type DashboardWidget } from "./studio/dashboard-studio";
import { ErrorNote, PageHeader, Panel, RowsSkeleton } from "./ui";

/*
 * The coach's dashboard on Dashboard Studio (spec 051 §7): one strip (today's sessions, my
 * teams' attendance, registers due, goals behind, the last five results), my teams' attendance
 * side by side, then the day's work — all inside the coach's own teams (the server scopes
 * every read).
 */

const link = "type-small font-semibold text-link underline-offset-4 hover:underline";

const DEFAULT_LAYOUT: readonly DashboardWidgetInstance[] = [
  { id: "coach.kpis", span: 3 },
  { id: "coach.today", span: 2 },
  { id: "coach.registers", span: 1 },
  { id: "coach.assessments", span: 1 },
  { id: "coach.byTeam", span: 2 },
];

export function CoachDashboard() {
  const { me } = useConsoleSession();
  const { t } = useI18n();
  const [register, setRegister] = useState<EventSummary | null>(null);
  const [raising, setRaising] = useState(false);
  useAssistantContext({
    kind: "dashboard",
    recordId: null,
    label: t("console.studio.dashboard.myDashboard"),
  });

  const widgets = useMemo<DashboardWidget[]>(
    () => [
      { id: "coach.kpis", label: t("console.analytics.coach.kpis"), render: () => <CoachKpis /> },
      {
        id: "coach.today",
        label: t("console.studio.dashboard.mySessionsToday"),
        render: () => <MySessionsToday />,
      },
      {
        id: "coach.registers",
        label: t("console.studio.dashboard.attendanceToTake"),
        render: () => <RegistersDue onTake={setRegister} />,
      },
      {
        id: "coach.assessments",
        label: t("console.studio.dashboard.assessmentsDue"),
        render: () => <AssessmentsDue />,
      },
      {
        id: "coach.byTeam",
        label: t("console.analytics.coach.byTeam"),
        render: () => <AttendanceByTeam />,
      },
    ],
    [t],
  );

  return (
    <>
      <DashboardStudio
        dashboardId="coach"
        defaults={DEFAULT_LAYOUT}
        header={(customize) => (
          <PageHeader
            actions={
              <>
                {moduleOn("raiseConcern") ? (
                  <Button
                    className="min-h-11 sm:min-h-9"
                    size="sm"
                    variant="secondary"
                    onPress={() => setRaising(true)}
                  >
                    <ShieldExclamation aria-hidden className="size-4" />
                    {t("console.studio.dashboard.raiseConcern")}
                  </Button>
                ) : null}
                {customize}
              </>
            }
            description={t("console.studio.dashboard.description", {
              date: formatWeekday(new Date()),
            })}
            title={
              me
                ? t("console.studio.dashboard.hello", { name: me.user.firstName })
                : t("console.studio.dashboard.yourDashboard")
            }
          />
        )}
        widgets={widgets}
      >
        <OnboardingResumeCard />
        <GetAppsCard />
      </DashboardStudio>
      <AttendanceRegisterDrawer session={register} onClose={() => setRegister(null)} />
      {moduleOn("raiseConcern") ? (
        <RaiseConcernDrawer isOpen={raising} onOpenChange={setRaising} />
      ) : null}
    </>
  );
}

function CoachKpis() {
  const { t } = useI18n();
  const today = useCoachToday();
  const stats = useAttendanceStats();
  const goals = useDevelopmentStats();
  const results = useFixtures({ when: "results", oursOnly: true });
  const due = today.data?.attendanceDue ?? [];
  // Last five results, newest first (win / draw / loss from our side).
  const form = (results.data ?? [])
    .map((r) => r.outcome)
    .filter((o): o is "win" | "draw" | "loss" => o !== null)
    .slice(0, 5);
  if (stats.isError) return <ErrorNote error={stats.error} onRetry={() => void stats.refetch()} />;
  if (!today.data || !stats.data)
    return <KpiStripSkeleton count={5} label={t("console.analytics.coach.kpis")} />;
  return (
    <KpiStrip label={t("console.analytics.coach.kpis")}>
      <MetricKpi
        detail={t("console.analytics.coach.rsvpsPending", {
          count: today.data.pendingRsvps,
        })}
        href="/schedule/calendar"
        label={t("console.analytics.coach.sessionsToday")}
        value={today.data.today.length}
      />
      <MetricKpi
        comparison={t("console.analytics.vsPrev30d")}
        kind="percent"
        label={t("console.analytics.coach.teamAttendance")}
        previous={stats.data.rate.previous}
        spark={stats.data.weekly.map((w) => w.rate)}
        value={stats.data.rate.value}
      />
      <MetricKpi
        detail={
          due.length
            ? t("console.analytics.coach.registersOpen")
            : t("console.analytics.coach.allCaughtUp")
        }
        href="/attendance"
        label={t("console.analytics.coach.registersDue")}
        tone={due.length ? "warning" : undefined}
        value={due.length}
      />
      <MetricKpi
        detail={
          goals.data
            ? t("console.analytics.coach.goalsDueSoon", { count: goals.data.goals.dueSoon })
            : undefined
        }
        href="/development/goals"
        label={t("console.analytics.coach.goalsBehind")}
        tone={goals.data?.goals.behind ? "warning" : undefined}
        value={goals.isError ? null : goals.data?.goals.behind}
      />
      <MetricKpi
        display={form.length ? <FormGuide form={form} /> : undefined}
        detail={
          form.length
            ? t("console.analytics.coach.formDetail", {
                won: form.filter((o) => o === "win").length,
                played: form.length,
              })
            : t("console.analytics.coach.noResults")
        }
        href="/competition/fixtures"
        label={t("console.analytics.coach.form")}
        value={
          results.isError ? null : results.data ? (form.length ? form.length : null) : undefined
        }
      />
    </KpiStrip>
  );
}

function MySessionsToday() {
  const { t } = useI18n();
  const today = useCoachToday();
  return (
    <Panel
      action={
        <Link className={link} to="/schedule/calendar">
          {t("console.studio.dashboard.schedule")}
        </Link>
      }
      title={t("console.studio.dashboard.mySessionsToday")}
    >
      <PageState
        error={today.error}
        isPending={!today.data}
        label={t("console.studio.dashboard.loadingToday")}
        onRetry={() => void today.refetch()}
        rows={3}
      >
        {today.data ? (
          today.data.today.length ? (
            <div className="divide-y divide-separator">
              {today.data.today.map((e) => (
                <EventRow key={e.event.id} item={e} />
              ))}
            </div>
          ) : (
            <EmptyState
              illustration="empty-schedule"
              title={t("console.studio.dashboard.noSessionsToday")}
              why={
                today.data.upcoming[0]
                  ? t("console.studio.dashboard.next", {
                      team: today.data.upcoming[0].team.name,
                      date: formatShortDate(today.data.upcoming[0].event.startsAt),
                    })
                  : t("console.studio.dashboard.nothingScheduled")
              }
            />
          )
        ) : null}
      </PageState>
    </Panel>
  );
}

function RegistersDue({ onTake }: { onTake: (e: EventSummary) => void }) {
  const { t } = useI18n();
  const today = useCoachToday();
  const due = today.data?.attendanceDue ?? [];
  return (
    <Panel
      description={t("console.studio.dashboard.attendanceHint")}
      title={t("console.studio.dashboard.attendanceToTake")}
    >
      {!today.data ? (
        <RowsSkeleton label={t("console.studio.dashboard.loadingRegisters")} rows={3} />
      ) : due.length ? (
        <ul className="divide-y divide-separator">
          {due.map((e) => (
            <li key={e.event.id} className="flex min-h-11 items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block truncate font-medium">{e.team.name}</span>
                <span className="type-small block text-muted">
                  {e.event.title} · {formatShortDate(e.event.startsAt)}
                </span>
              </span>
              <Button className="min-h-11 shrink-0 sm:min-h-9" size="sm" onPress={() => onTake(e)}>
                {t("console.studio.dashboard.takeRegister")}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          illustration="pennant-win"
          title={t("console.studio.dashboard.allRegistersIn")}
        />
      )}
    </Panel>
  );
}

function AssessmentsDue() {
  const { t } = useI18n();
  const tests = useTestSessions();
  const unfinished = (tests.data ?? []).filter(
    (s) => s.resultCount < s.athletes * Math.max(1, s.testKeys.length),
  );
  return (
    <Panel
      action={
        <Link className={link} to="/development/performance">
          {t("console.studio.dashboard.performanceTests")}
        </Link>
      }
      title={t("console.studio.dashboard.assessmentsDue")}
    >
      <PageState
        error={tests.error}
        isPending={!tests.data}
        label={t("console.studio.dashboard.loadingAssessments")}
        onRetry={() => void tests.refetch()}
        rows={3}
      >
        {unfinished.length ? (
          <ul className="divide-y divide-separator">
            {unfinished.slice(0, 5).map((s) => (
              <li key={s.id} className="flex min-h-11 items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{s.title}</span>
                  <span className="type-small block text-muted">
                    {s.team.name} · {formatShortDate(s.testedOn)} ·{" "}
                    {t("console.studio.dashboard.results", { count: s.resultCount })}
                  </span>
                </span>
                <Link className={link} to={`/development/performance/sessions/${s.id}`}>
                  {t("console.studio.dashboard.open")}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title={t("console.studio.dashboard.nothingDue")}
            why={t("console.studio.dashboard.nothingDueBody")}
          />
        )}
      </PageState>
    </Panel>
  );
}

function AttendanceByTeam() {
  const { t } = useI18n();
  const f = useMetricFormat();
  const stats = useAttendanceStats();
  return (
    <ChartCard
      description={t("console.analytics.coach.byTeamHint")}
      error={stats.error}
      href="/teams"
      hrefLabel={t("console.analytics.coach.teams")}
      isEmpty={!!stats.data && stats.data.teams.every((x) => x.rate.value === null)}
      isLoading={!stats.data}
      summary={
        stats.data
          ? stats.data.teams.map((x) => `${x.name}: ${f.value(x.rate.value, "percent")}`).join(", ")
          : undefined
      }
      title={t("console.analytics.coach.byTeam")}
      onRetry={() => void stats.refetch()}
    >
      <BarsChart
        horizontal
        data={(stats.data?.teams ?? []).map((x) => ({ team: x.name, rate: x.rate.value }))}
        height={Math.max(120, (stats.data?.teams.length ?? 0) * 44)}
        kind="percent"
        series={[{ key: "rate", label: t("console.analytics.series.attendance") }]}
        x="team"
      />
    </ChartCard>
  );
}

/** W · D · L chips, newest first — the word is always there, colour only reinforces it. */
function FormGuide({ form }: { form: readonly ("win" | "draw" | "loss")[] }) {
  const { t } = useI18n();
  const tone = {
    win: "bg-success-soft text-success",
    draw: "bg-surface-secondary text-muted",
    loss: "bg-danger-soft text-danger",
  };
  return (
    <span className="flex gap-1">
      {form.map((o, i) => (
        <abbr
          key={i}
          className={`inline-flex size-7 items-center justify-center rounded-surface type-small font-semibold no-underline ${tone[o]}`}
          title={t(`console.analytics.coach.outcome.${o}`)}
        >
          {t(`console.analytics.coach.outcomeShort.${o}`)}
        </abbr>
      ))}
    </span>
  );
}
