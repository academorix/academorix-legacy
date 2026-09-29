import {
  REGISTER_STATUS_LABEL,
  type EventSummary,
  type RegisterRow,
  type RegisterStatus,
} from "@academorix/api";
import { useAttendanceRegisters } from "@academorix/api/react";
import { CircleCheck, CircleInfo, Clock, TriangleExclamation } from "@gravity-ui/icons";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { useIsTeamScoped } from "@/lib/access";
import { useT } from "@/lib/i18n";

import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { formatShortDate, formatTimeRange } from "../format";
import { useUrlView, ViewSegment } from "../layout";
import { AttendanceRegisterDrawer } from "../schedule/attendance-register-drawer";
import { ToneChip, type ChipTone } from "../tone-chip";
import { filterToggle, KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { ALL } from "../filters";
import { ErrorNote } from "../ui";

/*
 * /attendance/registers — every session's register by date, team and status (open, late,
 * submitted, confirmed). A row opens the attendance-register drawer, where the coach takes or
 * edits it; this page is where the front desk and owners find the ones still open or late.
 * A coach sees his own teams' registers (the server scopes the read).
 */

const RANGES = [
  { id: "today", label: "Today", days: 0 },
  { id: "week", label: "7 days", days: 6 },
  { id: "month", label: "30 days", days: 29 },
] as const;
type RangeId = (typeof RANGES)[number]["id"];

const STATUS_TONE: Record<RegisterStatus, { tone: ChipTone; icon: typeof CircleInfo }> = {
  open: { tone: "accent", icon: Clock },
  late: { tone: "danger", icon: TriangleExclamation },
  submitted: { tone: "warning", icon: CircleInfo },
  confirmed: { tone: "success", icon: CircleCheck },
};

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export function RegistersView() {
  const teamScoped = useIsTeamScoped();
  const t = useT();
  const qc = useQueryClient();
  const [range, setRange] = useUrlView<RangeId>(
    "range",
    RANGES.map((r) => r.id),
    "week",
  );
  const days = RANGES.find((r) => r.id === range)?.days ?? 6;
  const query = useMemo(() => {
    const to = new Date();
    return { from: isoDay(new Date(to.getTime() - days * 86_400_000)), to: isoDay(to) };
  }, [days]);
  const registers = useAttendanceRegisters(query);
  const [open, setOpen] = useState<EventSummary | null>(null);
  const [status, setStatus] = useState<string>(ALL);
  const toggle = filterToggle(status, setStatus);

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

  const rows = registers.data ?? [];
  const count = (s: RegisterStatus) => rows.filter((r) => r.status === s).length;
  const teams = useMemo(
    () =>
      [...new Map(rows.map((r) => [r.session.team.id, r.session.team.name])).entries()]
        .map(([id, label]) => ({ id, label }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [rows],
  );

  const columns = useMemo<ResourceColumn<RegisterRow>[]>(
    () => [
      {
        id: "session",
        header: "Session",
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
        header: "When",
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
        header: "Status",
        card: "status",
        sortable: true,
        value: (r) => REGISTER_STATUS_LABEL[r.status],
        cell: (r) => (
          <ToneChip {...STATUS_TONE[r.status]} label={REGISTER_STATUS_LABEL[r.status]} />
        ),
      },
      {
        id: "marked",
        header: "Marked",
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
        header: "Present",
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
        header: "Coaches",
        card: "field",
        value: (r) => r.coachNames.join(", "),
      },
      {
        id: "submitted",
        header: "Submitted by",
        defaultHidden: true,
        value: (r) =>
          r.submittedByName
            ? `${r.submittedByName}${r.submittedAt ? ` · ${formatShortDate(r.submittedAt)}` : ""}`
            : "",
      },
    ],
    [],
  );

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={registers.data ? rows.length : null}
        description={
          teamScoped
            ? "Your teams' registers. Open one to take or finish attendance — a register is late 24 hours after the session ends."
            : "Every session's register. Open or late ones still need the coach; submitted ones wait to be confirmed. A register is late 24 hours after the session ends."
        }
        module="M5"
        status="live"
        title="Registers"
      >
        <ViewSegment
          ariaLabel="Date range"
          options={RANGES.map((r) => ({ id: r.id, label: r.label }))}
          value={range}
          onChange={setRange}
        />
      </ResourcePageHeader>
      {registers.isError ? (
        <ErrorNote error={registers.error} onRetry={() => void registers.refetch()} />
      ) : registers.isPending ? (
        <KpiStripSkeleton count={4} label={t("console.analytics.list.registers")} />
      ) : (
        <KpiStrip label={t("console.analytics.list.registers")}>
          <MetricKpi label={REGISTER_STATUS_LABEL.open} value={count("open")} {...toggle("open")} />
          <MetricKpi
            detail={count("late") ? "Chase the coach" : "Nothing overdue"}
            label={REGISTER_STATUS_LABEL.late}
            tone={count("late") ? "danger" : undefined}
            value={count("late")}
            {...toggle("late")}
          />
          <MetricKpi
            label={REGISTER_STATUS_LABEL.submitted}
            value={count("submitted")}
            {...toggle("submitted")}
          />
          <MetricKpi
            label={REGISTER_STATUS_LABEL.confirmed}
            value={count("confirmed")}
            {...toggle("confirmed")}
          />
        </KpiStrip>
      )}
      <ResourceTable<RegisterRow>
        ariaLabel="Registers"
        columns={columns}
        csvFilename="registers"
        empty={{
          title: "No registers in this range",
          description: "Registers appear once a session starts. Try a longer range.",
          illustration: "attendance",
        }}
        filters={[
          {
            id: "status",
            label: "Status",
            allLabel: "Any status",
            options: (Object.keys(REGISTER_STATUS_LABEL) as RegisterStatus[]).map((s) => ({
              id: s,
              label: REGISTER_STATUS_LABEL[s],
            })),
            match: (r, v) => r.status === v,
            value: status,
            onChange: setStatus,
          },
          ...(teams.length > 1
            ? [
                {
                  id: "team",
                  label: "Team",
                  allLabel: "All teams",
                  options: teams,
                  match: (r: RegisterRow, v: string) => r.session.team.id === v,
                },
              ]
            : []),
        ]}
        getRowId={(r) => r.session.event.id}
        initialSort={{ column: "when", direction: "descending" }}
        resource={resource}
        rowActions={[
          {
            id: "open",
            label: "Open register",
            onAction: (r) => setOpen(r.session),
          },
        ]}
        search={(r) => `${r.session.team.name} ${r.session.event.title} ${r.coachNames.join(" ")}`}
        searchPlaceholder="Team, session or coach"
        selectable={false}
        onView={(r) => setOpen(r.session)}
      />
      <AttendanceRegisterDrawer
        session={open}
        onClose={() => {
          setOpen(null);
          void qc.invalidateQueries({ queryKey: ["registers"] });
        }}
      />
    </div>
  );
}
