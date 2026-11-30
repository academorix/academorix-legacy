import { EmptyState } from "@/components/platform/empty-state";
import type { AdminStaffRow, BoardSession, FixtureView, StaffFile } from "@academorix/api";
import {
  useAttendanceStats,
  useAwards,
  useFixtures,
  useScheduleBoard,
} from "@academorix/api/react";
import { Cup } from "@gravity-ui/icons";
import { useMemo, useState } from "react";

import { moduleOn } from "@/functions/config.function";
import { useT } from "@/components/i18n/i18n";

import { KpiStrip, MetricKpi } from "../analytics";
import { DrawerSection } from "../drawer";
import { eventKindLabel, formatDate, formatShortDate, formatTime, percent } from "../format";
import { SportTag } from "../programme";
import { ToneChip } from "../tone-chip";
import { PageState } from "@/components/platform/page-states";

/*
 * Coach 360 tabs — the coaching view of a staff member, read from the services that own each
 * fact (no copies): sessions and matches on the schedule board filtered to this coach
 * (scheduling), results from competition, attendance from reports, awards from development.
 * Everything is narrowed to the coach's teams; the server scopes every read to the caller.
 * Window: the last 90 days and the next 60.
 */

const DAY = 86_400_000;

/** One stable window per mount, so the board query key doesn't move every render. */
function useWindow() {
  const [w] = useState(() => {
    const now = Date.now();
    return {
      now: new Date(now).toISOString(),
      from: new Date(now - 90 * DAY).toISOString(),
      to: new Date(now + 60 * DAY).toISOString(),
    };
  });
  return w;
}

function useCoachData(row: AdminStaffRow) {
  const w = useWindow();
  const teamIds = useMemo(() => new Set<string>(row.teams.map((x) => x.id)), [row.teams]);
  const board = useScheduleBoard({ from: w.from, to: w.to, coachStaffId: row.staff.id });
  const results = useFixtures({ when: "results", oursOnly: true }, teamIds.size > 0);
  const upcoming = useFixtures({ when: "upcoming", oursOnly: true }, teamIds.size > 0);
  const stats = useAttendanceStats(undefined, teamIds.size > 0);
  const awards = useAwards(undefined, teamIds.size > 0 && moduleOn("awards"));
  const sessions = board.data?.sessions ?? [];
  const past = sessions.filter((s) => s.end < w.now && s.status !== "cancelled");
  const next = sessions
    .filter((s) => s.start >= w.now && s.status !== "cancelled")
    .sort((a, b) => a.start.localeCompare(b.start));
  const ours = (f: FixtureView) => !!f.team && teamIds.has(f.team.id);
  const played = (results.data ?? []).filter(ours);
  const fixtures = (upcoming.data ?? []).filter(ours);
  const teamRows = (stats.data?.teams ?? []).filter((r) => teamIds.has(r.teamId));
  const attended = teamRows.reduce(
    (acc, r) =>
      r.rate.value === null ? acc : { w: acc.w + r.sessions, v: acc.v + r.rate.value * r.sessions },
    { w: 0, v: 0 },
  );
  const record = (teamId?: string) => {
    const xs = played.filter((f) => !teamId || f.team?.id === teamId);
    return {
      played: xs.length,
      win: xs.filter((f) => f.outcome === "win").length,
      draw: xs.filter((f) => f.outcome === "draw").length,
      loss: xs.filter((f) => f.outcome === "loss").length,
    };
  };
  return {
    board,
    results,
    stats,
    awards,
    past,
    next,
    played,
    fixtures,
    teamRows,
    attendance: attended.w ? attended.v / attended.w : null,
    record,
    teamAwards: (awards.data ?? []).filter(
      (a) => a.teamId && teamIds.has(a.teamId) && !a.revokedAt,
    ),
  };
}

function SessionRow({ s }: { s: BoardSession }) {
  const t = useT();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-surface border border-separator p-3">
      <span className="min-w-0">
        <span className="block font-medium">
          <bdi dir="auto">{s.title}</bdi>
        </span>
        <span className="type-small text-muted">
          {formatShortDate(s.start)} · {formatTime(s.start)} · <bdi dir="auto">{s.teamName}</bdi>
          {s.venue ? (
            <>
              {" · "}
              <bdi dir="auto">{s.venue}</bdi>
            </>
          ) : null}
        </span>
      </span>
      <span className="flex items-center gap-2">
        <ToneChip
          label={eventKindLabel(s.kind, s.sportKey)}
          tone={s.kind === "match" ? "accent" : "default"}
        />
        {s.status === "completed" ? (
          <ToneChip label={t("console.coach360.session.completed")} tone="success" />
        ) : null}
      </span>
    </li>
  );
}

export function TeamList({ row }: { row: AdminStaffRow }) {
  const t = useT();
  return row.teams.length ? (
    <ul className="space-y-2">
      {row.teams.map((tm) => (
        <li key={tm.id} className="flex flex-wrap items-center gap-2">
          <SportTag sportKey={tm.sportKey} />
          <span className="font-medium">
            <bdi dir="auto">{tm.name}</bdi>
          </span>
          <span className="type-small text-muted">
            {tm.role === "head_coach"
              ? t("console.staff.role.head")
              : t("console.staff.role.assistant")}
            {tm.ageGroup ? ` · ${tm.ageGroup}` : ""}
          </span>
        </li>
      ))}
    </ul>
  ) : (
    <p className="type-small text-muted">{t("console.staff.overview.noTeams")}</p>
  );
}

// --- overview --------------------------------------------------------------------------------

export function CoachOverviewTab({ file: f, row }: { file: StaffFile; row: AdminStaffRow }) {
  const t = useT();
  const d = useCoachData(row);
  const r = d.record();
  return (
    <div className="space-y-6">
      <KpiStrip label={t("console.coach360.kpis")}>
        <MetricKpi label={t("console.coach360.kpi.teams")} value={row.teams.length} />
        <MetricKpi
          detail={t("console.coach360.kpi.last90")}
          label={t("console.coach360.kpi.sessions")}
          value={d.board.data ? d.past.length : undefined}
        />
        <MetricKpi
          kind="percent"
          label={t("console.coach360.kpi.attendance")}
          value={d.stats.data ? d.attendance : undefined}
        />
        <MetricKpi
          display={r.played ? t("console.coach360.record", r) : undefined}
          label={t("console.coach360.kpi.record")}
          value={d.results.data ? (r.played ? r.win : null) : undefined}
        />
        <MetricKpi label={t("console.coach360.kpi.achievements")} value={f.achievements.length} />
      </KpiStrip>
      <DrawerSection title={t("console.coach360.next")}>
        <PageState
          error={d.board.error}
          isPending={!d.board.data}
          label={t("console.coach360.loading")}
          rows={3}
          onRetry={() => void d.board.refetch()}
        >
          {d.next.length ? (
            <ul className="space-y-2">
              {d.next.slice(0, 3).map((s) => (
                <SessionRow key={s.eventId} s={s} />
              ))}
            </ul>
          ) : (
            <p className="type-small text-muted">{t("console.coach360.noUpcoming")}</p>
          )}
        </PageState>
      </DrawerSection>
      <DrawerSection title={t("console.staff.tab.teams")}>
        <TeamList row={row} />
      </DrawerSection>
      {f.achievements.length ? (
        <DrawerSection title={t("console.staff.tab.achievements")}>
          <ul className="space-y-1.5">
            {f.achievements.slice(0, 3).map((a) => (
              <li key={a.id} className="flex items-center gap-2 type-small">
                <Cup aria-hidden className="size-3.5 text-muted" />
                <bdi dir="auto">{a.title}</bdi>
                <span className="type-small text-muted">· {formatDate(a.achievedOn)}</span>
              </li>
            ))}
          </ul>
        </DrawerSection>
      ) : null}
    </div>
  );
}

// --- teams -----------------------------------------------------------------------------------

export function CoachTeamsTab({ row }: { row: AdminStaffRow }) {
  const t = useT();
  const d = useCoachData(row);
  if (!row.teams.length)
    return (
      <EmptyState
        title={t("console.coach360.teams.empty")}
        why={t("console.coach360.teams.emptyBody")}
      />
    );
  return (
    <ul className="space-y-2">
      {row.teams.map((tm) => {
        const a = d.teamRows.find((x) => x.teamId === tm.id);
        const r = d.record(tm.id);
        return (
          <li key={tm.id} className="space-y-2 rounded-surface border border-separator p-3">
            <div className="flex flex-wrap items-center gap-2">
              <SportTag sportKey={tm.sportKey} />
              <span className="font-medium">
                <bdi dir="auto">{tm.name}</bdi>
              </span>
              <span className="type-small text-muted">
                {tm.role === "head_coach"
                  ? t("console.staff.role.head")
                  : t("console.staff.role.assistant")}
                {tm.ageGroup ? ` · ${tm.ageGroup}` : ""}
              </span>
            </div>
            <p className="type-small text-muted">
              {t("console.coach360.teams.line", {
                attendance: percent(a?.rate.value),
                sessions: a?.sessions ?? 0,
                record: r.played
                  ? t("console.coach360.record", r)
                  : t("console.coach360.noResults"),
              })}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

// --- schedule + sessions ---------------------------------------------------------------------

export function CoachScheduleTab({ row }: { row: AdminStaffRow }) {
  const t = useT();
  const d = useCoachData(row);
  const recent = [...d.past].sort((a, b) => b.start.localeCompare(a.start)).slice(0, 20);
  return (
    <PageState
      error={d.board.error}
      isPending={!d.board.data}
      label={t("console.coach360.loading")}
      rows={5}
      onRetry={() => void d.board.refetch()}
    >
      <div className="space-y-6">
        <DrawerSection title={t("console.coach360.schedule.upcoming")}>
          {d.next.length ? (
            <ul className="space-y-2">
              {d.next.map((s) => (
                <SessionRow key={s.eventId} s={s} />
              ))}
            </ul>
          ) : (
            <p className="type-small text-muted">{t("console.coach360.noUpcoming")}</p>
          )}
        </DrawerSection>
        <DrawerSection title={t("console.coach360.schedule.recent")}>
          {recent.length ? (
            <ul className="space-y-2">
              {recent.map((s) => (
                <SessionRow key={s.eventId} s={s} />
              ))}
            </ul>
          ) : (
            <p className="type-small text-muted">{t("console.coach360.schedule.noRecent")}</p>
          )}
        </DrawerSection>
      </div>
    </PageState>
  );
}

// --- matches ---------------------------------------------------------------------------------

const OUTCOME_TONE = { win: "success", draw: "default", loss: "danger" } as const;

function FixtureRow({ f }: { f: FixtureView }) {
  const t = useT();
  const opponent = f.ourSide === "away" ? f.home.name : (f.away?.name ?? null);
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-surface border border-separator p-3">
      <span className="min-w-0">
        <span className="block font-medium">
          <bdi dir="auto">{f.team?.name ?? f.home.name}</bdi>
          {opponent ? (
            <span className="font-normal text-muted">
              {" "}
              {t("console.coach360.matches.vs")} <bdi dir="auto">{opponent}</bdi>
            </span>
          ) : null}
        </span>
        <span className="type-small text-muted">
          {formatShortDate(f.startsAt)} · <bdi dir="auto">{f.competitionName}</bdi>
        </span>
      </span>
      <span className="flex items-center gap-2">
        {f.scoreLabel ? <span className="type-data font-semibold">{f.scoreLabel}</span> : null}
        {f.outcome ? (
          <ToneChip
            label={t(`console.coach360.outcome.${f.outcome}`)}
            tone={OUTCOME_TONE[f.outcome]}
          />
        ) : null}
      </span>
    </li>
  );
}

export function CoachMatchesTab({ row }: { row: AdminStaffRow }) {
  const t = useT();
  const d = useCoachData(row);
  if (!row.teams.length)
    return (
      <EmptyState
        title={t("console.coach360.teams.empty")}
        why={t("console.coach360.teams.emptyBody")}
      />
    );
  const r = d.record();
  return (
    <PageState
      error={d.results.error}
      isPending={!d.results.data}
      label={t("console.coach360.loading")}
      rows={5}
      onRetry={() => void d.results.refetch()}
    >
      <div className="space-y-6">
        <KpiStrip label={t("console.coach360.matches.kpis")}>
          <MetricKpi label={t("console.coach360.matches.played")} value={r.played} />
          <MetricKpi label={t("console.coach360.outcome.win")} tone="success" value={r.win} />
          <MetricKpi label={t("console.coach360.outcome.draw")} value={r.draw} />
          <MetricKpi
            label={t("console.coach360.outcome.loss")}
            tone={r.loss ? "danger" : undefined}
            value={r.loss}
          />
          <MetricKpi
            kind="percent"
            label={t("console.coach360.matches.winRate")}
            value={r.played ? r.win / r.played : null}
          />
        </KpiStrip>
        <DrawerSection title={t("console.coach360.matches.upcoming")}>
          {d.fixtures.length ? (
            <ul className="space-y-2">
              {d.fixtures.map((f) => (
                <FixtureRow key={f.id} f={f} />
              ))}
            </ul>
          ) : (
            <p className="type-small text-muted">{t("console.coach360.matches.noUpcoming")}</p>
          )}
        </DrawerSection>
        <DrawerSection title={t("console.coach360.matches.results")}>
          {d.played.length ? (
            <ul className="space-y-2">
              {d.played.map((f) => (
                <FixtureRow key={f.id} f={f} />
              ))}
            </ul>
          ) : (
            <p className="type-small text-muted">{t("console.coach360.noResults")}</p>
          )}
        </DrawerSection>
      </div>
    </PageState>
  );
}

// --- player outcomes -------------------------------------------------------------------------

export function CoachPlayersTab({ row }: { row: AdminStaffRow }) {
  const t = useT();
  const d = useCoachData(row);
  if (!row.teams.length)
    return (
      <EmptyState
        title={t("console.coach360.teams.empty")}
        why={t("console.coach360.teams.emptyBody")}
      />
    );
  return (
    <div className="space-y-6">
      <DrawerSection title={t("console.coach360.players.attendance")}>
        <PageState
          error={d.stats.error}
          isPending={!d.stats.data}
          label={t("console.coach360.loading")}
          rows={3}
          onRetry={() => void d.stats.refetch()}
        >
          {d.teamRows.length ? (
            <KpiStrip label={t("console.coach360.players.attendance")}>
              {d.teamRows.map((r) => (
                <MetricKpi
                  key={r.teamId}
                  comparison={t("console.coach360.players.vsPrevious")}
                  detail={t("console.coach360.players.sessions", { count: r.sessions })}
                  kind="percent"
                  label={r.name}
                  previous={r.rate.previous}
                  value={r.rate.value}
                />
              ))}
            </KpiStrip>
          ) : (
            <p className="type-small text-muted">{t("console.coach360.players.noAttendance")}</p>
          )}
        </PageState>
      </DrawerSection>
      <DrawerSection title={t("console.coach360.players.awards")}>
        <PageState
          error={d.awards.error}
          isPending={!d.awards.data}
          label={t("console.coach360.loading")}
          rows={3}
          onRetry={() => void d.awards.refetch()}
        >
          {d.teamAwards.length ? (
            <ul className="space-y-2">
              {d.teamAwards.slice(0, 30).map((a) => (
                <li
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-surface border border-separator p-3"
                >
                  <span className="min-w-0">
                    <span className="block font-medium">
                      <bdi dir="auto">{a.athleteName}</bdi>
                    </span>
                    <span className="type-small text-muted">
                      <bdi dir="auto">{a.templateName}</bdi>
                      {a.teamName ? (
                        <>
                          {" · "}
                          <bdi dir="auto">{a.teamName}</bdi>
                        </>
                      ) : null}
                    </span>
                  </span>
                  <span className="type-small text-muted">{formatDate(a.issuedAt)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="type-small text-muted">{t("console.coach360.players.noAwards")}</p>
          )}
        </PageState>
      </DrawerSection>
    </div>
  );
}
