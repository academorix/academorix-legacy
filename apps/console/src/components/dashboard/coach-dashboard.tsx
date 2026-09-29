import type { EventSummary } from "@academorix/api";
import { useCoachToday, useMyTeams } from "@academorix/api/react";
import { useTestSessions } from "@academorix/api/react";
import { ShieldExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { Link } from "react-router";

import { useConsoleSession } from "@/lib/console-session";

import { SummariseChip, useAssistantContext } from "./assistant";
import { EventRow } from "./event-row";
import { formatShortDate, formatWeekday } from "./format";
import { PageShell } from "./layout";
import { RaiseConcernDrawer } from "./safety/raise-concern-drawer";
import { AttendanceRegisterDrawer } from "./schedule/attendance-register-drawer";
import { EmptyNote, ErrorNote, Panel, RowsSkeleton, StatTile, StatTileSkeleton } from "./ui";

/*
 * The coach's dashboard: my sessions today, attendance to take, test sessions to finish
 * and my teams — all inside the coach's own teams (the server scopes every read).
 */

const link = "type-small font-semibold text-link underline-offset-4 hover:underline";

export function CoachDashboard() {
  const { me } = useConsoleSession();
  const today = useCoachToday();
  const teams = useMyTeams();
  const tests = useTestSessions();
  const [register, setRegister] = useState<EventSummary | null>(null);
  const [raising, setRaising] = useState(false);
  useAssistantContext({ kind: "dashboard", recordId: null, label: "My dashboard" });

  const due = today.data?.attendanceDue ?? [];
  const unfinished = (tests.data ?? []).filter(
    (s) => s.resultCount < s.athletes * Math.max(1, s.testKeys.length),
  );

  return (
    <PageShell
      actions={
        <>
          <SummariseChip prompt="What needs my attention today?" />
          <Button
            className="min-h-11 sm:min-h-9"
            size="sm"
            variant="secondary"
            onPress={() => setRaising(true)}
          >
            <ShieldExclamation aria-hidden className="size-4" />
            Raise a concern
          </Button>
        </>
      }
      description={`${formatWeekday(new Date())} · your teams only`}
      title={me ? `Hello, ${me.user.firstName}` : "Your dashboard"}
      variant="list"
    >
      <div className="space-y-6">
        <section aria-label="Your day" className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {!today.data ? (
            Array.from({ length: 4 }, (_, i) => <StatTileSkeleton key={i} />)
          ) : (
            <>
              <StatTile label="Sessions today" value={today.data.today.length} />
              <StatTile
                detail={due.length ? "Past sessions still open" : "All caught up"}
                label="Attendance to take"
                tone={due.length ? "warning" : undefined}
                value={due.length}
              />
              <StatTile label="Assessments due" value={tests.data ? unfinished.length : "—"} />
              <StatTile label="RSVPs pending" value={today.data.pendingRsvps} />
            </>
          )}
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <Panel
            action={
              <Link className={link} to="/schedule">
                Schedule
              </Link>
            }
            title="My sessions today"
          >
            {today.isError ? (
              <ErrorNote error={today.error} onRetry={() => void today.refetch()} />
            ) : !today.data ? (
              <RowsSkeleton label="Loading today's sessions" rows={3} />
            ) : today.data.today.length ? (
              <div className="divide-y divide-separator">
                {today.data.today.map((e) => (
                  <EventRow key={e.event.id} item={e} />
                ))}
              </div>
            ) : (
              <EmptyNote illustration="empty-schedule" title="No sessions today">
                {today.data.upcoming[0]
                  ? `Next: ${today.data.upcoming[0].team.name}, ${formatShortDate(today.data.upcoming[0].event.startsAt)}.`
                  : "Nothing scheduled."}
              </EmptyNote>
            )}
          </Panel>

          <Panel
            description="Sessions that happened but whose register isn't submitted."
            title="Attendance to take"
          >
            {!today.data ? (
              <RowsSkeleton label="Loading registers" rows={3} />
            ) : due.length ? (
              <ul className="divide-y divide-separator">
                {due.map((e) => (
                  <li
                    key={e.event.id}
                    className="flex min-h-11 items-center justify-between gap-3 py-2"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{e.team.name}</span>
                      <span className="type-small block text-muted">
                        {e.event.title} · {formatShortDate(e.event.startsAt)}
                      </span>
                    </span>
                    <Button
                      className="min-h-11 shrink-0 sm:min-h-9"
                      size="sm"
                      onPress={() => setRegister(e)}
                    >
                      Take register
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyNote illustration="pennant-win" title="All registers are in" />
            )}
          </Panel>

          <Panel
            action={
              <Link className={link} to="/development/performance">
                Performance tests
              </Link>
            }
            title="Assessments due"
          >
            {tests.isError ? (
              <ErrorNote error={tests.error} onRetry={() => void tests.refetch()} />
            ) : !tests.data ? (
              <RowsSkeleton label="Loading assessments" rows={3} />
            ) : unfinished.length ? (
              <ul className="divide-y divide-separator">
                {unfinished.slice(0, 5).map((s) => (
                  <li key={s.id} className="flex min-h-11 items-center justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{s.title}</span>
                      <span className="type-small block text-muted">
                        {s.team.name} · {formatShortDate(s.testedOn)} · {s.resultCount} results
                      </span>
                    </span>
                    <Link className={link} to={`/development/performance/sessions/${s.id}`}>
                      Open
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyNote title="Nothing due">Every test session has its results.</EmptyNote>
            )}
          </Panel>

          <Panel
            action={
              <Link className={link} to="/teams">
                Teams
              </Link>
            }
            title="My teams"
          >
            {teams.isError ? (
              <ErrorNote error={teams.error} onRetry={() => void teams.refetch()} />
            ) : !teams.data ? (
              <RowsSkeleton label="Loading your teams" rows={3} />
            ) : teams.data.length ? (
              <ul className="divide-y divide-separator">
                {teams.data.map((t) => (
                  <li
                    key={t.team.id}
                    className="flex min-h-11 items-center justify-between gap-3 py-2"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{t.team.name}</span>
                      <span className="type-small block text-muted">
                        {t.role === "head_coach" ? "Head coach" : "Assistant"} · {t.athleteCount}{" "}
                        athletes
                        {t.nextEvent
                          ? ` · next ${formatShortDate(t.nextEvent.event.startsAt)}`
                          : ""}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyNote title="No teams yet">An admin assigns coaches to teams.</EmptyNote>
            )}
          </Panel>
        </div>
      </div>
      <AttendanceRegisterDrawer session={register} onClose={() => setRegister(null)} />
      <RaiseConcernDrawer isOpen={raising} onOpenChange={setRaising} />
    </PageShell>
  );
}
