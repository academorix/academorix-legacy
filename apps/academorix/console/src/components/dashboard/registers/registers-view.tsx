import { zoneDay, type RegisterRow, type RegisterStatus } from "@academorix/api";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useAttendanceRegisters } from "@academorix/api/react";
import { CircleCheck, CircleInfo, Clock, Eye, TriangleExclamation } from "@gravity-ui/icons";
import { useQueryClient } from "@tanstack/react-query";
import { clsx } from "clsx";
import { useCallback, useMemo, useState } from "react";

import { useActionRunner, useDeclareActions, type ActionDef } from "@/components/platform/actions";
import { EmptyState } from "@/components/platform/empty-state";
import { FillMeter } from "@/components/platform/fill-meter";
import { SelectedMark } from "@/components/platform/selected-mark";
import { FocusModeButton, FocusModeShell, registerFocus } from "@/components/platform/focus-mode";
import { useIsTeamScoped } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";

import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { useLeaveGuard } from "../drawer/leave-guard";
import { useMediaQuery } from "../crud/use-media-query";
import { formatShortDate, formatTime, formatTimeRange } from "../format";
import { ProgrammeTab } from "../programme";
import { useUrlView, ViewSegment } from "../layout";
import { ToneChip, type ChipTone } from "../tone-chip";
import { filterToggle, KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { ALL } from "../filters";
import { ErrorNote, RowsSkeleton } from "../ui";
import { useAllOfLevel } from "@academorix/tenancy";

import { firstRegister, registerDays, registerFigures } from "./registers-model";
import { RegisterPane, SessionRegisterSheet } from "./session-register";
import { useNow } from "@/hooks/use-now";

/*
 * /attendance/registers — every session's register by date, team and status (open, late,
 * submitted, confirmed). The owner and the front desk get the figures and the registers as a
 * table (5g.7 ResourceTable); a row opens the register drawer. A coach (his own teams' registers,
 * the server scopes the read) gets the AttendanceRegister board's two panes: the registers as
 * cards, today's first, and the chosen register marked in place beside them (a drawer below the
 * wide layout).
 */

const RANGES = [
  { id: "today", label: "console.analytics.overview.today" as const, days: 0 },
  { id: "week", label: "console.registers.registers.7Days" as const, days: 6 },
  { id: "month", label: "console.registers.registers.30Days" as const, days: 29 },
] as const;
type RangeId = (typeof RANGES)[number]["id"];

const STATUS_TONE: Record<RegisterStatus, { tone: ChipTone; icon: typeof CircleInfo }> = {
  open: { tone: "accent", icon: Clock },
  late: { tone: "danger", icon: TriangleExclamation },
  submitted: { tone: "warning", icon: CircleInfo },
  confirmed: { tone: "success", icon: CircleCheck },
};

const STATUS_KEY = {
  open: "console.registers.status.open",
  late: "console.registers.status.late",
  submitted: "console.registers.status.submitted",
  confirmed: "console.registers.status.confirmed",
} as const satisfies Record<RegisterStatus, AcademorixMessageKey>;

export function RegistersView() {
  const openedAt = useNow();
  const teamScoped = useIsTeamScoped();
  const t = useT();
  const allOf = useAllOfLevel();
  const qc = useQueryClient();
  const [range, setRange] = useUrlView<RangeId>(
    "range",
    RANGES.map((r) => r.id),
    "week",
  );
  const days = RANGES.find((r) => r.id === range)?.days ?? 6;
  // The academy's calendar days, not UTC's: late in the evening a UTC "today" is already
  // yesterday for a Dubai academy and its sessions fell out of the window.
  const { timezone: zone } = useAcademyDefaults();
  const query = useMemo(() => {
    // Fixed at the moment the screen opened (useNow), in the academy's calendar days (ACA-2169).
    return {
      from: zoneDay(openedAt - days * 86_400_000, zone),
      to: zoneDay(openedAt, zone),
      zone,
    };
  }, [openedAt, days, zone]);
  const registers = useAttendanceRegisters(query);
  const [open, setOpen] = useState<RegisterRow | null>(null);
  const [status, setStatus] = useState<string>(ALL);
  const toggle = filterToggle(status, setStatus);
  const [focus, setFocus] = useState(false);
  const [openView, setOpenView] = useState<"register" | "record">("register");
  // A saved or submitted register changes its row: the list reads again.
  const refresh = () => void qc.invalidateQueries({ queryKey: ["registers"] });

  const resource = useResource<RegisterRow>({
    noun: "register",
    plural: "registers",
    module: "M5",
    list: {
      data: registers.data,
      isPending: registers.isPending,
      isError: registers.isError,
      error: registers.error,
      isFetching: registers.isFetching,
      refetch: () => void registers.refetch(),
    },
  });

  // One array per answer, so the memos below run when the data changes, not on every render.
  const rows = useMemo(() => registers.data ?? [], [registers.data]);
  const figures = useMemo(() => registerFigures(rows), [rows]);
  const count = (s: RegisterStatus) => rows.filter((r) => r.status === s).length;
  const teams = useMemo(
    () =>
      [...new Map(rows.map((r) => [r.session.team.id, r.session.team.name])).entries()]
        .map(([id, label]) => ({ id, label }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [rows],
  );

  // Opening a register changes nothing, so it costs nothing: declared once, shown in the row menu.
  const runner = useActionRunner();
  const actionDefs: ActionDef<RegisterRow>[] = [
    {
      id: "open",
      label: t("console.registers.registers.openRegister"),
      icon: <Eye aria-hidden className="size-4" />,
      needs: "one",
      cost: "free",
      spots: ["row"],
      run: ([r]) => setOpen(r ?? null),
    },
  ];
  useDeclareActions(t("console.actions.pageHeading"), actionDefs, runner);

  const columns = useMemo<ResourceColumn<RegisterRow>[]>(
    () => [
      {
        id: "session",
        header: t("console.development.performance.colSession"),
        isPrimary: true,
        sortable: true,
        value: (r) => `${r.session.team.name} · ${r.session.event.title}`,
        cell: (r) => (
          <span className="block min-w-0">
            <span className="block truncate font-semibold">{r.session.team.name}</span>
            <span className="type-small block truncate text-muted">
              {r.session.event.title} · {r.session.branchName}
            </span>
          </span>
        ),
      },
      {
        id: "when",
        header: t("console.care.safety.settings.when"),
        sortable: true,
        card: "subtitle",
        value: (r) => r.session.event.startsAt,
        cell: (r) => (
          <span className="whitespace-nowrap tabular-nums">
            {formatShortDate(r.session.event.startsAt)} ·{" "}
            {formatTimeRange(r.session.event.startsAt, r.session.event.endsAt)}
          </span>
        ),
      },
      {
        id: "status",
        header: t("console.goals.fact.status"),
        card: "status",
        sortable: true,
        value: (r) => t(STATUS_KEY[r.status]),
        cell: (r) => (
          <span title={r.rejectReason ?? undefined}>
            <RegisterStatusChip row={r} />
          </span>
        ),
      },
      {
        id: "marked",
        header: t("console.registers.registers.marked"),
        align: "end",
        card: "field",
        value: (r) => `${r.marked}/${r.rosterSize}`,
        cell: (r) => (
          <span className="tabular-nums">
            {r.marked}/{r.rosterSize}
          </span>
        ),
      },
      {
        id: "present",
        header: t("console.athletes.attendance.present"),
        align: "end",
        card: "field",
        value: (r) => (r.marked ? r.present : ""),
        cell: (r) =>
          r.marked ? (
            <span className="tabular-nums">{r.present}</span>
          ) : (
            <span className="text-muted">—</span>
          ),
      },
      {
        id: "coaches",
        header: t("console.enrollment.privateSessions.coaches"),
        card: "field",
        value: (r) => r.coachNames.join(", "),
      },
      {
        id: "submitted",
        header: t("console.finance.expenses.col.submittedBy"),
        defaultHidden: true,
        value: (r) =>
          r.submittedByName
            ? `${r.submittedByName}${r.submittedAt ? ` · ${formatShortDate(r.submittedAt)}` : ""}`
            : "",
      },
    ],
    [t],
  );

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={registers.data ? rows.length : null}
        description={
          teamScoped
            ? t("console.registers.teamScopedDescription")
            : t("console.registers.allDescription")
        }
        module="M5"
        status="live"
        secondary={
          <>
            <ViewSegment
              ariaLabel={t("console.registers.registers.dateRange")}
              options={RANGES.map((r) => ({ id: r.id, label: t(r.label) }))}
              value={range}
              onChange={setRange}
            />
            {teamScoped ? null : <FocusModeButton onPress={() => setFocus(true)} />}
          </>
        }
        title={t("nav.item.registers")}
      />
      {teamScoped ? (
        registers.isError ? (
          <ErrorNote error={registers.error} onRetry={() => void registers.refetch()} />
        ) : (
          <CoachRegisters
            isPending={registers.isPending}
            openedAt={openedAt}
            rows={rows}
            zone={zone}
            onOpen={(r, view) => {
              setOpenView(view);
              setOpen(r);
            }}
            onSaved={refresh}
          />
        )
      ) : null}
      {teamScoped ? null : registers.isError ? (
        <ErrorNote error={registers.error} onRetry={() => void registers.refetch()} />
      ) : registers.isPending ? (
        <KpiStripSkeleton count={5} label={t("console.analytics.list.registers")} />
      ) : (
        <KpiStrip label={t("console.analytics.list.registers")}>
          <MetricKpi label={t(STATUS_KEY.open)} value={count("open")} {...toggle("open")} />
          <MetricKpi
            detail={
              count("late")
                ? t("console.registers.chaseCoach")
                : t("console.registers.nothingOverdue")
            }
            label={t(STATUS_KEY.late)}
            tone={count("late") ? "danger" : undefined}
            value={count("late")}
            {...toggle("late")}
          />
          <MetricKpi
            label={t(STATUS_KEY.submitted)}
            value={count("submitted")}
            {...toggle("submitted")}
          />
          <MetricKpi
            label={t(STATUS_KEY.confirmed)}
            value={count("confirmed")}
            {...toggle("confirmed")}
          />
          <MetricKpi
            detail={t("console.registers.kpi.turnoutDetail", { marked: figures.marked })}
            kind="percent"
            label={t("console.registers.kpi.turnout")}
            value={figures.marked ? figures.present / figures.marked : null}
          />
        </KpiStrip>
      )}
      {teamScoped ? null : (
        <ResourceTable<RegisterRow>
          actions={{ defs: actionDefs, runner }}
          ariaLabel={t("nav.item.registers")}
          columns={columns}
          csvFilename="registers"
          empty={{
            title: t("console.registers.registers.noRegistersInThisRange"),
            description: t("console.registers.registers.registersAppearOnceASession"),
            illustration: "attendance",
          }}
          filters={[
            {
              id: "status",
              label: t("console.goals.fact.status"),
              allLabel: t("console.registers.anyStatus"),
              options: (Object.keys(STATUS_KEY) as RegisterStatus[]).map((s) => ({
                id: s,
                label: t(STATUS_KEY[s]),
              })),
              match: (r, v) => r.status === v,
              value: status,
              onChange: setStatus,
            },
            ...(teams.length > 1
              ? [
                  {
                    id: "team",
                    label: t("console.assistant.kind.team"),
                    allLabel: allOf("team", t("console.registers.allTeams")),
                    options: teams,
                    match: (r: RegisterRow, v: string) => r.session.team.id === v,
                  },
                ]
              : []),
          ]}
          getRowId={(r) => r.session.event.id}
          initialSort={{ column: "when", direction: "descending" }}
          resource={resource}
          search={(r) =>
            `${r.session.team.name} ${r.session.event.title} ${r.coachNames.join(" ")}`
          }
          searchPlaceholder={t("console.registers.registers.teamSessionOrCoach")}
          onView={(r) => setOpen(r)}
        />
      )}
      <RegistersFocus
        isOpen={focus}
        late={count("late")}
        rows={rows}
        updatedAt={registers.dataUpdatedAt}
        onClose={() => setFocus(false)}
      />
      <SessionRegisterSheet
        coachNames={open?.coachNames}
        initialView={openView}
        session={open?.session ?? null}
        onClose={() => {
          setOpen(null);
          setOpenView("register");
          refresh();
        }}
      />
    </div>
  );
}

/**
 * A coach's registers (the AttendanceRegister board): the cards grouped "Today" and "Earlier", each
 * with its programme tab, status, a marked meter and one line, and on a wide screen the chosen
 * register marked in place beside them. Choosing another register while marks are unsaved asks
 * first. Below the wide layout a card opens the register drawer instead.
 */
function CoachRegisters({
  rows,
  isPending,
  openedAt,
  zone,
  onOpen,
  onSaved,
}: {
  rows: readonly RegisterRow[];
  isPending: boolean;
  openedAt: number;
  zone: string;
  onOpen: (row: RegisterRow, view: "register" | "record") => void;
  onSaved: () => void;
}) {
  const t = useT();
  const wide = useMediaQuery("(min-width: 1024px)");
  const days = useMemo(
    () => registerDays(rows, zoneDay(openedAt, zone), (iso) => zoneDay(Date.parse(iso), zone)),
    [rows, openedAt, zone],
  );
  const [chosenId, setChosenId] = useState<string | null>(null);
  const chosen =
    rows.find((r) => r.session.event.id === chosenId) ?? (wide ? firstRegister(days) : null);
  const [dirty, setDirty] = useState(false);
  const onDirtyChange = useCallback((d: boolean) => setDirty(d), []);
  const guard = useLeaveGuard(dirty);
  if (isPending) return <RowsSkeleton label={t("console.analytics.list.registers")} rows={5} />;
  if (!rows.length)
    return (
      <EmptyState
        illustration="attendance"
        title={t("console.registers.registers.noRegistersInThisRange")}
        why={t("console.registers.registers.registersAppearOnceASession")}
      />
    );
  const choose = (r: RegisterRow) => {
    if (!wide) return onOpen(r, "register");
    if (r.session.event.id === chosen?.session.event.id) return;
    guard.guard(() => setChosenId(r.session.event.id));
  };
  const groups = [
    {
      id: "today",
      title: t("console.registers.list.today", {
        day: formatShortDate(new Date(openedAt).toISOString()),
      }),
      rows: days.today,
    },
    { id: "earlier", title: t("console.registers.list.earlier"), rows: days.earlier },
  ].filter((g) => g.rows.length > 0);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
      <nav
        aria-label={t("console.registers.list.label")}
        className="min-w-0 space-y-4"
        data-testid="register-cards"
      >
        {groups.map((g) => (
          <section key={g.id} aria-labelledby={`registers-${g.id}`} className="space-y-2">
            <h2
              className="type-small flex items-center justify-between font-semibold"
              id={`registers-${g.id}`}
            >
              {g.title}
              <span className="type-caption rounded-full bg-surface-secondary px-1.5 tabular-nums">
                {g.rows.length}
              </span>
            </h2>
            <ul className="m-0 list-none space-y-2 p-0">
              {g.rows.map((r) => (
                <li key={r.session.event.id}>
                  <RegisterCard
                    chosen={wide && r.session.event.id === chosen?.session.event.id}
                    row={r}
                    onPress={() => choose(r)}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>
      {wide && chosen ? (
        <RegisterPane
          key={chosen.session.event.id}
          coachNames={chosen.coachNames}
          session={chosen.session}
          onDirtyChange={onDirtyChange}
          onOpenRecord={() => onOpen(chosen, "record")}
          onSaved={onSaved}
        />
      ) : null}
      {guard.prompt}
    </div>
  );
}

/** One register as a card: time and team, status, how much is marked, and what it still needs. */
function RegisterCard({
  row,
  chosen,
  onPress,
}: {
  row: RegisterRow;
  chosen: boolean;
  onPress: () => void;
}) {
  const t = useT();
  const s = row.session;
  const marked = t("console.registers.list.marked", { done: row.marked, total: row.rosterSize });
  return (
    <button
      aria-current={chosen ? "true" : undefined}
      className={clsx(
        "flex min-h-11 w-full gap-3 rounded-control border bg-surface p-3 text-start transition-colors hover:bg-surface-row-hover focus-visible:outline-2 focus-visible:outline-focus",
        chosen ? "border-(--lit-edge) bg-accent-soft" : "border-separator",
      )}
      type="button"
      onClick={onPress}
    >
      <ProgrammeTab className="-skew-x-12 self-stretch" sportKey={s.team.sportKey} />
      <span className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0 truncate font-semibold">
            <span className="tabular-nums">{formatTime(s.event.startsAt)}</span> {s.team.name}
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            <RegisterStatusChip row={row} />
            <SelectedMark shown={chosen} />
          </span>
        </span>
        <FillMeter
          label={t("console.registers.list.meter", { team: s.team.name })}
          max={row.rosterSize}
          tone={row.status === "late" ? "danger" : "accent"}
          value={row.marked}
          valueText={marked}
        />
        <span className="type-small truncate text-muted">
          {row.rejectReason
            ? t("console.registers.list.needsCorrection", { reason: row.rejectReason })
            : `${marked} · ${s.branchName}`}
        </span>
      </span>
    </button>
  );
}

function RegisterStatusChip({ row }: { row: RegisterRow }) {
  const t = useT();
  return row.rejectReason ? (
    <ToneChip
      icon={TriangleExclamation}
      label={t("console.registers.status.needsCorrection")}
      tone="danger"
    />
  ) : (
    <ToneChip {...STATUS_TONE[row.status]} label={t(STATUS_KEY[row.status])} />
  );
}

/** Attendance → registers in Focus Mode: today's present / absent, one bar per session. */
function RegistersFocus({
  isOpen,
  rows,
  late,
  updatedAt,
  onClose,
}: {
  isOpen: boolean;
  rows: readonly RegisterRow[];
  late: number;
  updatedAt: number;
  onClose: () => void;
}) {
  const openedAt = useNow();
  const t = useT();
  const { timezone: zone } = useAcademyDefaults();
  const f = useMemo(
    () => registerFocus(rows, zoneDay(openedAt, zone), (iso) => zoneDay(Date.parse(iso), zone)),
    [openedAt, rows, zone],
  );
  return (
    <FocusModeShell
      empty={
        <EmptyState
          illustration="attendance"
          title={t("console.focus.registers.empty")}
          why={t("console.focus.registers.emptyWhy")}
        />
      }
      isOpen={isOpen}
      kpis={
        <KpiStrip label={t("console.focus.registers.title")}>
          <MetricKpi
            detail={t("console.focus.ofExpected", { expected: f.expected })}
            label={t("console.athletes.attendance.present")}
            progress={f.expected ? f.present / f.expected : null}
            size="lg"
            tone="success"
            value={f.present}
          />
          <MetricKpi label={t("console.athletes.attendance.absent")} size="lg" value={f.absent} />
          <MetricKpi
            label={t("console.athletes.attendance.notMarked")}
            size="lg"
            tone={f.unmarked ? "warning" : undefined}
            value={f.unmarked}
          />
          <MetricKpi
            label={t(STATUS_KEY.late)}
            size="lg"
            tone={late ? "danger" : undefined}
            value={late}
          />
        </KpiStrip>
      }
      progress={f.progress}
      progressLabel={t("console.focus.registers.sessions")}
      title={t("console.focus.registers.title")}
      updatedAt={updatedAt}
      onClose={onClose}
    />
  );
}
