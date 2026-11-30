import { zoneDay, type EventSummary, type RegisterRow, type RegisterStatus } from "@academorix/api";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useAttendanceRegisters } from "@academorix/api/react";
import { CircleCheck, CircleInfo, Clock, Eye, TriangleExclamation } from "@gravity-ui/icons";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { useActionRunner, useDeclareActions, type ActionDef } from "@/components/platform/actions";
import { EmptyState } from "@/components/platform/empty-state";
import { FocusModeButton, FocusModeShell, registerFocus } from "@/components/platform/focus-mode";
import { useIsTeamScoped } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";

import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { formatShortDate, formatTimeRange } from "../format";
import { useUrlView, ViewSegment } from "../layout";
import { ToneChip, type ChipTone } from "../tone-chip";
import { filterToggle, KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { ALL } from "../filters";
import { ErrorNote } from "../ui";
import { useAllOfLevel } from "@academorix/tenancy";

import { registerFigures } from "./registers-model";
import { SessionRegisterSheet } from "./session-register";
import { useNow } from "@/hooks/use-now";

/*
 * /attendance/registers — every session's register by date, team and status (open, late,
 * submitted, confirmed). A row opens the attendance-register drawer, where the coach takes or
 * edits it; this page is where the front desk and owners find the ones still open or late.
 * A coach sees his own teams' registers (the server scopes the read).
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
  const [open, setOpen] = useState<EventSummary | null>(null);
  const [status, setStatus] = useState<string>(ALL);
  const toggle = filterToggle(status, setStatus);
  const [focus, setFocus] = useState(false);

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
      run: ([r]) => setOpen(r!.session),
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
        cell: (r) =>
          r.rejectReason ? (
            <span title={r.rejectReason}>
              <ToneChip
                icon={TriangleExclamation}
                label={t("console.registers.status.needsCorrection")}
                tone="danger"
              />
            </span>
          ) : (
            <ToneChip {...STATUS_TONE[r.status]} label={t(STATUS_KEY[r.status])} />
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
        secondary={<FocusModeButton onPress={() => setFocus(true)} />}
        title={t("nav.item.registers")}
      >
        <ViewSegment
          ariaLabel={t("console.registers.registers.dateRange")}
          options={RANGES.map((r) => ({ id: r.id, label: t(r.label) }))}
          value={range}
          onChange={setRange}
        />
      </ResourcePageHeader>
      {registers.isError ? (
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
        search={(r) => `${r.session.team.name} ${r.session.event.title} ${r.coachNames.join(" ")}`}
        searchPlaceholder={t("console.registers.registers.teamSessionOrCoach")}
        onView={(r) => setOpen(r.session)}
      />
      <RegistersFocus
        isOpen={focus}
        late={count("late")}
        rows={rows}
        updatedAt={registers.dataUpdatedAt}
        onClose={() => setFocus(false)}
      />
      <SessionRegisterSheet
        session={open}
        onClose={() => {
          setOpen(null);
          void qc.invalidateQueries({ queryKey: ["registers"] });
        }}
      />
    </div>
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
