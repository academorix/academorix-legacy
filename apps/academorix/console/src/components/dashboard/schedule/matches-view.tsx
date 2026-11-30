import type { EventSummary, FixtureView, RegisterStatus } from "@academorix/api";
import {
  useAdminEvents,
  useAttendanceRegisters,
  useCancelEvent,
  useChaseRsvps,
  useFixtures,
  useStudioLineups,
} from "@academorix/api/react";
import { roleCan } from "@academorix/iam";
import { CircleCheck, Clock } from "@gravity-ui/icons";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { notify } from "@/components/platform/notify";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useIsTeamScoped } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";

import { filterToggle, KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import {
  bulkConfirm,
  ResourcePageHeader,
  ResourceTable,
  runBulk,
  useResource,
  type BulkAction,
  type ResourceColumn,
} from "../crud";
import { ReasonDialog } from "../reason-dialog";
import { ALL } from "../filters";
import { formatShortDate, formatTime } from "../format";
import { useUrlView, ViewSegment } from "../layout";
import { ToneChip } from "../tone-chip";
import { MatchDrawer } from "./match-drawer";
import { useAllOfLevel } from "@academorix/tenancy";
import { academyToday } from "../datetime";

/*
 * Schedule › Matches (/schedule/matches) — every match event on the schedule: competition
 * fixtures (competition mirrors each of ours as a `match` event) and friendlies / scrimmages
 * added through the new-session flow. One row per event, enriched from three reads the
 * console already has: the fixture (competition link + score), the Coach Studio lineup
 * attached to the event, and the attendance register. A coach sees his own teams only —
 * the server scopes every read. Competition › Fixtures stays the competition page.
 */

export type MatchSide = "home" | "away";
export type AttendanceState = "open" | "submitted";

export interface MatchRow {
  summary: EventSummary;
  fixture: FixtureView | null;
  opponent: string | null;
  side: MatchSide | null;
  lineupSet: boolean | null;
  /** null before the register opens (or when it can't be read). */
  attendance: AttendanceState | null;
  /** "2–1" with the outcome, or null before a result. */
  result: { label: string; outcome: "win" | "draw" | "loss" | null } | null;
}

const WINDOW_DAYS = 90;
const DAY = 86_400_000;
const isoDay = (ms: number) => academyToday(new Date(ms));

const ATTENDANCE: Record<RegisterStatus, AttendanceState> = {
  open: "open",
  late: "open",
  submitted: "submitted",
  confirmed: "submitted",
};

/** Joins a match event with its fixture, lineup and register. */
export function toMatchRow(
  s: EventSummary,
  fixture: FixtureView | undefined,
  lineups: ReadonlySet<string> | null,
  registers: ReadonlyMap<string, RegisterStatus> | null,
): MatchRow {
  const e = s.event;
  const ourSide = fixture?.ourSide;
  const side: MatchSide | null = fixture
    ? ourSide === "away"
      ? "away"
      : ourSide
        ? "home"
        : null
    : e.homeAway;
  const opponent = fixture
    ? ((side === "away" ? fixture.home.name : fixture.away?.name) ?? null)
    : e.opponent;
  const result = fixture?.scoreLabel
    ? { label: fixture.scoreLabel, outcome: fixture.outcome }
    : e.result
      ? { label: `${e.result.ours}–${e.result.theirs}`, outcome: e.result.outcome }
      : null;
  const reg = registers?.get(e.id);
  return {
    summary: s,
    fixture: fixture ?? null,
    opponent,
    side,
    lineupSet: lineups ? lineups.has(e.id) : null,
    attendance: reg ? ATTENDANCE[reg] : null,
    result,
  };
}

export function MatchesView() {
  const t = useT();
  const allOf = useAllOfLevel();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const qc = useQueryClient();
  const role = useConsoleSession().me?.consoleRole ?? null;
  const canManage = roleCan(role, "events.manage"); // @academorix/iam
  const teamScoped = useIsTeamScoped();
  const [when, setWhen] = useUrlView<"upcoming" | "past">("when", ["upcoming", "past"], "upcoming");
  // Strip filters (the table remounts per window, so they reset with it).
  const [type, setType] = useState<string>(ALL);
  const [outcome, setOutcome] = useState<string>(ALL);
  const [lineup, setLineup] = useState<string>(ALL);
  const switchWhen = (next: "upcoming" | "past") => {
    setType(ALL);
    setOutcome(ALL);
    setLineup(ALL);
    setWhen(next);
  };
  const [open, setOpen] = useState<MatchRow | null>(null);
  const chase = useChaseRsvps();
  const cancel = useCancelEvent();
  const [cancelling, setCancelling] = useState<readonly MatchRow[] | null>(null);
  // Bulk only on upcoming, still-scheduled matches. Competition fixtures are moved or called off
  // from the competition, so a bulk cancel covers friendlies only (the drawer handles the rest).
  const upcoming = (r: MatchRow) =>
    r.summary.event.status === "scheduled" && Date.parse(r.summary.event.startsAt) > now;
  const awaiting = (r: MatchRow) => upcoming(r) && r.summary.rsvp.pending > 0;
  const cancellable = (r: MatchRow) => upcoming(r) && r.fixture === null;
  const bulkActions: readonly BulkAction<MatchRow>[] = canManage
    ? [
        {
          id: "chase",
          label: t("console.matches.bulk.chase"),
          confirm: (picked) =>
            bulkConfirm(t, t("console.matches.bulk.chase"), picked.filter(awaiting).length),
          onAction: (picked) =>
            runBulk(t, picked, (r) => chase.mutateAsync({ eventId: r.summary.event.id }), {
              applies: awaiting,
              done: (count) => t("console.matches.bulk.chased", { count }),
            }),
        },
        {
          id: "cancel",
          label: t("console.matches.bulk.cancel"),
          tone: "danger",
          onAction: (picked) => {
            const eligible = picked.filter(cancellable);
            if (eligible.length === 0) notify.warning(t("console.bulk.result.none"));
            else setCancelling(eligible);
          },
        },
      ]
    : [];

  // A 90-day window either side of now (the events read caps a request at 93 days).
  const [now] = useState(() => Date.now());
  const range = useMemo(
    () =>
      when === "upcoming"
        ? {
            from: new Date(now - DAY).toISOString(),
            to: new Date(now + WINDOW_DAYS * DAY).toISOString(),
          }
        : {
            from: new Date(now - WINDOW_DAYS * DAY).toISOString(),
            to: new Date(now).toISOString(),
          },
    [now, when],
  );
  const events = useAdminEvents({ ...range, kind: "match" });
  const fixtures = useFixtures({ oursOnly: true });
  const lineups = useStudioLineups();
  const registers = useAttendanceRegisters(
    when === "upcoming"
      ? { from: isoDay(now), to: isoDay(now) }
      : { from: isoDay(now - WINDOW_DAYS * DAY), to: isoDay(now) },
  );

  // Back from "Add friendly" (or a cancel in the drawer): the events read is stale.
  useEffect(() => {
    if (pathname.endsWith("/schedule/matches"))
      void qc.invalidateQueries({ queryKey: ["admin", "events"] });
  }, [pathname, qc]);

  const rows = useMemo<MatchRow[] | undefined>(() => {
    // Competition vs friendly comes from the fixtures read — wait for it rather than guess.
    if (!events.data || !fixtures.data) return undefined;
    const byEvent = new Map(
      fixtures.data.filter((f) => f.eventId).map((f) => [f.eventId as string, f]),
    );
    const attached = lineups.data
      ? new Set(lineups.data.flatMap((l) => (l.eventId ? [l.eventId as string] : [])))
      : null;
    const regs = registers.data
      ? new Map(registers.data.map((r) => [r.session.event.id as string, r.status]))
      : null;
    const wantUpcoming = when === "upcoming";
    return events.data
      .filter((s) =>
        wantUpcoming ? Date.parse(s.event.endsAt) >= now : Date.parse(s.event.endsAt) < now,
      )
      .map((s) => toMatchRow(s, byEvent.get(s.event.id), attached, regs));
  }, [events.data, fixtures.data, lineups.data, registers.data, when, now]);

  const failed = events.isError ? events : fixtures.isError ? fixtures : null;
  const retry = () => {
    void events.refetch();
    void fixtures.refetch();
  };
  const resource = useResource<MatchRow>({
    noun: "match",
    plural: "matches",
    module: "M5",
    list: {
      data: rows,
      isPending: events.isPending || fixtures.isPending,
      isError: failed !== null,
      error: failed?.error ?? null,
      isFetching: events.isFetching || fixtures.isFetching,
      refetch: retry,
    },
  });

  const teams = useMemo(
    () =>
      [...new Map((rows ?? []).map((r) => [r.summary.team.id, r.summary.team.name])).entries()]
        .map(([id, label]) => ({ id, label }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [rows],
  );

  const columns = useMemo<ResourceColumn<MatchRow>[]>(() => {
    const sideLabel = (s: MatchSide | null) =>
      s ? t(s === "home" ? "console.matches.home" : "console.matches.away") : "";
    return [
      {
        id: "when",
        header: t("console.matches.col.date"),
        sortable: true,
        card: "subtitle",
        value: (r) => r.summary.event.startsAt,
        cell: (r) => (
          <span className="whitespace-nowrap tabular-nums">
            {formatShortDate(r.summary.event.startsAt)} · {formatTime(r.summary.event.startsAt)}
          </span>
        ),
      },
      {
        id: "team",
        header: t("console.matches.col.team"),
        isPrimary: true,
        sortable: true,
        value: (r) => `${r.summary.team.name} v ${r.opponent ?? ""}`,
        cell: (r) => (
          <span className="block min-w-0">
            <span
              className={
                r.summary.event.status === "cancelled"
                  ? "block truncate font-semibold text-muted line-through"
                  : "block truncate font-semibold"
              }
            >
              {r.summary.team.name}
            </span>
            <span className="type-small block truncate text-muted">
              {r.summary.event.status === "cancelled"
                ? t("console.matches.cancelled")
                : r.summary.branchName}
            </span>
          </span>
        ),
      },
      {
        id: "opponent",
        header: t("console.matches.col.opponent"),
        sortable: true,
        card: "field",
        value: (r) => r.opponent ?? "",
        // A gala session has no single opponent; a friendly without one is still to confirm.
        cell: (r) =>
          r.opponent ?? (
            <span className="text-muted">{r.fixture ? "—" : t("console.matches.tbc")}</span>
          ),
      },
      {
        id: "side",
        header: t("console.matches.col.homeAway"),
        card: "field",
        value: (r) => sideLabel(r.side),
        cell: (r) => (r.side ? sideLabel(r.side) : <span className="text-muted">—</span>),
      },
      {
        id: "venue",
        header: t("console.matches.col.venue"),
        card: "field",
        value: (r) => r.summary.event.venue,
      },
      {
        id: "competition",
        header: t("console.matches.col.competition"),
        sortable: true,
        card: "field",
        value: (r) => r.fixture?.competitionName ?? t("console.matches.friendly"),
        cell: (r) =>
          r.fixture ? (
            <Link
              className="text-link underline-offset-2 hover:underline"
              to={`/competition/fixtures/${r.fixture.id}`}
              onClick={(e) => e.stopPropagation()}
            >
              {r.fixture.competitionName}
            </Link>
          ) : (
            <span className="text-muted">{t("console.matches.friendly")}</span>
          ),
      },
      {
        id: "rsvp",
        header: t("console.matches.col.rsvp"),
        card: "field",
        value: (r) =>
          t("console.matches.rsvpSummary", {
            going: r.summary.rsvp.confirmed,
            awaiting: r.summary.rsvp.pending,
            notGoing: r.summary.rsvp.declined,
          }),
        cell: (r) => (
          <span
            aria-label={t("console.matches.rsvpSummary", {
              going: r.summary.rsvp.confirmed,
              awaiting: r.summary.rsvp.pending,
              notGoing: r.summary.rsvp.declined,
            })}
            className="type-data whitespace-nowrap tabular-nums"
          >
            <span className="text-success">{r.summary.rsvp.confirmed}</span>
            <span className="text-muted"> / {r.summary.rsvp.pending} / </span>
            <span className="text-danger">{r.summary.rsvp.declined}</span>
          </span>
        ),
      },
      {
        id: "lineup",
        header: t("console.matches.col.lineup"),
        card: "field",
        value: (r) =>
          r.lineupSet === null
            ? ""
            : t(r.lineupSet ? "console.matches.lineupSet" : "console.matches.lineupNotSet"),
        cell: (r) =>
          r.lineupSet === null ? (
            <span className="text-muted">—</span>
          ) : r.lineupSet ? (
            <ToneChip icon={CircleCheck} label={t("console.matches.lineupSet")} tone="success" />
          ) : (
            <span className="whitespace-nowrap text-muted">
              {t("console.matches.lineupNotSet")}
            </span>
          ),
      },
      {
        id: "attendance",
        header: t("console.matches.col.attendance"),
        card: "status",
        value: (r) =>
          r.attendance
            ? t(
                r.attendance === "open"
                  ? "console.matches.attendanceOpen"
                  : "console.matches.attendanceSubmitted",
              )
            : "",
        cell: (r) =>
          r.attendance === "open" ? (
            <ToneChip icon={Clock} label={t("console.matches.attendanceOpen")} tone="accent" />
          ) : r.attendance === "submitted" ? (
            <ToneChip
              icon={CircleCheck}
              label={t("console.matches.attendanceSubmitted")}
              tone="success"
            />
          ) : (
            <span className="text-muted">—</span>
          ),
      },
      {
        id: "result",
        header: t("console.matches.col.result"),
        align: "end",
        card: "field",
        value: (r) => r.result?.label ?? "",
        cell: (r) =>
          r.result ? (
            <span className="font-semibold whitespace-nowrap tabular-nums">
              {r.result.label}
              {r.result.outcome ? (
                <span className="type-small ms-1.5 font-normal text-muted">
                  {t(`console.matches.outcome.${r.result.outcome}`)}
                </span>
              ) : null}
            </span>
          ) : (
            <span className="text-muted">—</span>
          ),
      },
    ];
  }, [t]);

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={rows ? rows.length : null}
        description={t(
          teamScoped ? "console.matches.description.coach" : "console.matches.description",
        )}
        module="M5"
        primary={
          canManage
            ? {
                label: t("console.matches.addFriendly"),
                module: "M5",
                onPress: () => void navigate("new?kind=match"),
              }
            : undefined
        }
        status="live"
        title={t("console.matches.title")}
      >
        <ViewSegment
          ariaLabel={t("console.matches.when")}
          options={[
            { id: "upcoming", label: t("console.matches.upcoming") },
            { id: "past", label: t("console.matches.past") },
          ]}
          value={when}
          onChange={switchWhen}
        />
      </ResourcePageHeader>
      {!rows ? (
        <KpiStripSkeleton count={4} label={t("console.analytics.list.matches")} />
      ) : when === "upcoming" ? (
        <KpiStrip label={t("console.analytics.list.matches")}>
          <MetricKpi
            label={t("console.analytics.list.upcomingMatches")}
            value={rows.length}
            isActive={type === ALL && lineup === ALL}
            onPress={() => {
              setType(ALL);
              setLineup(ALL);
            }}
          />
          <MetricKpi
            label={t("console.matches.filter.competition")}
            value={rows.filter((r) => r.fixture !== null).length}
            {...filterToggle(type, setType)("competition")}
          />
          <MetricKpi
            label={t("console.matches.friendly")}
            value={rows.filter((r) => r.fixture === null).length}
            {...filterToggle(type, setType)("friendly")}
          />
          <MetricKpi
            label={t("console.analytics.list.lineupMissing")}
            tone={rows.some((r) => r.lineupSet === false) ? "warning" : undefined}
            value={
              rows.some((r) => r.lineupSet !== null)
                ? rows.filter((r) => r.lineupSet === false).length
                : null
            }
            {...filterToggle(lineup, setLineup)("missing")}
          />
        </KpiStrip>
      ) : (
        <KpiStrip label={t("console.analytics.list.matches")}>
          <MetricKpi
            label={t("console.analytics.list.played")}
            value={rows.filter((r) => r.result).length}
            isActive={outcome === ALL}
            onPress={() => setOutcome(ALL)}
          />
          {(["win", "draw", "loss"] as const).map((o) => (
            <MetricKpi
              key={o}
              label={t(`console.analytics.list.outcome.${o}`)}
              tone={o === "loss" ? undefined : o === "win" ? "success" : undefined}
              value={rows.filter((r) => r.result?.outcome === o).length}
              {...filterToggle(outcome, setOutcome)(o)}
            />
          ))}
        </KpiStrip>
      )}
      <ResourceTable<MatchRow>
        // Remount per window so the default sort follows it (soonest / latest first).
        key={when}
        ariaLabel={t("console.matches.title")}
        bulkActions={bulkActions}
        columns={columns}
        csvFilename="matches"
        empty={{
          title: t("console.matches.empty"),
          description: t(
            when === "upcoming" ? "console.matches.empty.upcoming" : "console.matches.empty.past",
          ),
          illustration: "empty-schedule",
        }}
        filters={[
          ...(teams.length > 1
            ? [
                {
                  id: "team",
                  label: t("console.matches.col.team"),
                  allLabel: allOf("team", t("console.matches.filter.allTeams")),
                  options: teams,
                  match: (r: MatchRow, v: string) => r.summary.team.id === v,
                },
              ]
            : []),
          {
            id: "type",
            label: t("console.matches.filter.type"),
            allLabel: t("console.matches.filter.allTypes"),
            options: [
              { id: "competition", label: t("console.matches.filter.competition") },
              { id: "friendly", label: t("console.matches.friendly") },
            ],
            match: (r, v) => (v === "competition" ? r.fixture !== null : r.fixture === null),
            value: type,
            onChange: setType,
          },
          ...(when === "past"
            ? [
                {
                  id: "outcome",
                  label: t("console.analytics.list.result"),
                  allLabel: t("console.analytics.list.anyResult"),
                  options: (["win", "draw", "loss"] as const).map((o) => ({
                    id: o,
                    label: t(`console.analytics.list.outcome.${o}`),
                  })),
                  match: (r: MatchRow, v: string) => r.result?.outcome === v,
                  value: outcome,
                  onChange: setOutcome,
                },
              ]
            : [
                {
                  id: "lineup",
                  label: t("console.analytics.list.lineup"),
                  allLabel: t("console.analytics.list.anyLineup"),
                  options: [{ id: "missing", label: t("console.analytics.list.lineupMissing") }],
                  match: (r: MatchRow, v: string) => v !== "missing" || r.lineupSet === false,
                  value: lineup,
                  onChange: setLineup,
                },
              ]),
          {
            id: "side",
            label: t("console.matches.col.homeAway"),
            allLabel: t("console.matches.filter.allSides"),
            options: [
              { id: "home", label: t("console.matches.home") },
              { id: "away", label: t("console.matches.away") },
            ],
            match: (r, v) => r.side === v,
          },
        ]}
        getRowId={(r) => r.summary.event.id}
        initialSort={{
          column: "when",
          direction: when === "upcoming" ? "ascending" : "descending",
        }}
        resource={resource}
        rowActions={[{ id: "open", label: t("console.matches.open"), onAction: (r) => setOpen(r) }]}
        search={(r) =>
          `${r.summary.team.name} ${r.opponent ?? ""} ${r.summary.event.venue} ${r.fixture?.competitionName ?? ""}`
        }
        searchPlaceholder={t("console.matches.search")}
        onView={setOpen}
      />
      <ReasonDialog
        body={t("console.matches.bulk.cancelBody")}
        confirmLabel={t("console.matches.bulk.cancel")}
        isOpen={cancelling !== null}
        reasonLabel={t("console.matches.bulk.cancelReason")}
        title={t("console.matches.bulk.cancelTitle", { count: cancelling?.length ?? 0 })}
        onConfirm={async (reason) => {
          if (!cancelling?.length) return;
          await runBulk(
            t,
            cancelling,
            (r) => cancel.mutateAsync({ eventId: r.summary.event.id, reason }),
            { done: (count) => t("console.matches.bulk.cancelled", { count }) },
          );
        }}
        onOpenChange={(o) => !o && setCancelling(null)}
      />
      <MatchDrawer
        row={open}
        onClose={() => {
          setOpen(null);
          void qc.invalidateQueries({ queryKey: ["admin", "events"] });
        }}
      />
    </div>
  );
}
