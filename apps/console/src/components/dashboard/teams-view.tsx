import type { AdminTeamRow } from "@academorix/api";
import { useTenantContext } from "@academorix/api/react";
import { sport } from "@academorix/domain";
import { Bell, PersonPlus } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { useT } from "@/lib/i18n";

import {
  GatedButton,
  ResourceDetail,
  ResourcePageHeader,
  ResourceTable,
  standardRowActions,
  useResource,
  type BulkAction,
  type ResourceColumn,
} from "./crud";
import { useOpenRecord } from "@/components/platform/records/use-open-record";

import { SummariseChip, useAssistantContext } from "./assistant";
import { useConsoleList, type TeamRecord } from "./refine";
import { eventKindLabel, formatShortDate, formatTimeRange, percent } from "./format";
import { LEVEL_LABEL } from "./labels";
import { SportTag } from "./programme";
import { ResourceKpis } from "@/components/platform";

type TeamForm = {
  name: string;
  sportKey: string | null;
  ageGroup: string;
  level: string | null;
  capacity: number | null;
  headCoach: string;
};

/** Roster fill as a meter: count / capacity, "Full" in words when it is. */
export function RosterMeter({
  count,
  capacity,
  label,
}: {
  count: number;
  capacity: number;
  label: string;
}) {
  const fill = capacity ? Math.min(100, Math.round((count / capacity) * 100)) : 0;
  const full = capacity > 0 && count >= capacity;
  return (
    <span className="flex min-w-28 flex-col gap-1">
      <span className="type-data text-sm">
        <span className="font-semibold">{count}</span>
        <span className="text-muted"> / {capacity}</span>
        {full ? <span className="ms-1.5 text-xs font-semibold text-warning">Full</span> : null}
      </span>
      <span
        aria-label={`${label} roster`}
        aria-valuemax={capacity}
        aria-valuemin={0}
        aria-valuenow={count}
        aria-valuetext={`${count} of ${capacity} places`}
        className="h-1.5 overflow-hidden rounded-full bg-surface-secondary"
        role="meter"
      >
        <span
          className={clsx("block h-full rounded-full", full ? "bg-warning" : "bg-(--mark)")}
          style={{ width: `${fill}%` }}
        />
      </span>
    </span>
  );
}

const BULK: readonly BulkAction<AdminTeamRow>[] = [
  {
    id: "coach",
    label: "Assign coach",
    icon: <PersonPlus aria-hidden className="size-4" />,
    availableIn: "M3",
  },
  {
    id: "message",
    label: "Message families",
    icon: <Bell aria-hidden className="size-4" />,
    availableIn: "M10",
  },
  {
    id: "archive",
    label: "Archive",
    tone: "danger",
    availableIn: "M3",
    confirm: (rows) => ({
      title: `Archive ${rows.length} team${rows.length === 1 ? "" : "s"}?`,
      body: "Archived teams keep their season history but leave schedules and rosters.",
      confirmLabel: "Archive",
    }),
  },
];

/** The open team as assistant context, and its "✨ Summarise" chip. */
function TeamSummarise({ id, name }: { id: string; name: string }) {
  useAssistantContext({ kind: "team", recordId: id, label: name });
  return <SummariseChip prompt={`Summarise ${name}'s month`} />;
}

export function TeamsView() {
  const t = useT();
  const list = useConsoleList<TeamRecord>("teams");
  const overlay = useTenantContext().data?.tenant.sports;
  const teams = useResource<AdminTeamRow, TeamForm>({
    noun: "team",
    plural: "teams",
    module: "M3",
    list,
  });
  // `?open=<team id>` opens a team's drawer (record links, ⌘K, QR codes).
  const [, setOpenId, selected] = useOpenRecord(teams.rows, (r) => r.team.id);
  const navigate = useNavigate();

  const rows = teams.rows ?? [];
  const sports = [...new Set(rows.map((r) => r.team.sportKey))];
  const branches = [...new Set(rows.map((r) => r.branchName))].sort();

  const columns = useMemo<ResourceColumn<AdminTeamRow>[]>(
    () => [
      {
        id: "name",
        header: "Team",
        isPrimary: true,
        sortable: true,
        minWidth: 200,
        value: (r) => r.team.name,
        cell: (r) => (
          <span className="min-w-0">
            <span className="block font-semibold">{r.team.name}</span>
            <span className="type-small block text-muted">
              {r.team.ageGroup} · {LEVEL_LABEL[r.team.level]}
              {r.team.status === "archived" ? " · Archived" : ""}
            </span>
          </span>
        ),
      },
      {
        id: "sport",
        header: "Sport",
        card: "subtitle",
        sortable: true,
        value: (r) => sport(r.team.sportKey).name,
        cell: (r) => <SportTag sportKey={r.team.sportKey} />,
      },
      { id: "branch", header: "Branch", sortable: true, card: "field", value: (r) => r.branchName },
      {
        id: "coach",
        header: "Head coach",
        sortable: true,
        card: "field",
        value: (r) => r.headCoach ?? "",
        cell: (r) => r.headCoach ?? <span className="text-muted">Unassigned</span>,
      },
      {
        id: "roster",
        header: "Roster",
        sortable: true,
        value: (r) => r.athleteCount,
        cell: (r) => (
          <RosterMeter capacity={r.team.capacity} count={r.athleteCount} label={r.team.name} />
        ),
      },
      {
        id: "attendance",
        header: "Attendance",
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.attendanceRate,
        cell: (r) => percent(r.attendanceRate),
      },
      {
        id: "next",
        header: "Next session",
        sortable: true,
        value: (r) => r.nextEvent?.event.startsAt ?? "",
        cell: (r) =>
          r.nextEvent ? (
            <span className="text-sm">
              <span className="block">
                {eventKindLabel(r.nextEvent.event.kind, r.nextEvent.event.sportKey, overlay)}
              </span>
              <span className="type-data type-small text-muted">
                {formatShortDate(r.nextEvent.event.startsAt)} ·{" "}
                {formatTimeRange(r.nextEvent.event.startsAt, r.nextEvent.event.endsAt)}
              </span>
            </span>
          ) : (
            <span className="text-muted">None scheduled</span>
          ),
      },
    ],
    [overlay],
  );

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={teams.rows?.length}
        description={t("console.teams.description")}
        module="M3"
        primary={{
          label: t("console.teams.new"),
          module: "M3",
          onPress: () => void navigate("/teams/new"),
        }}
        status="live"
        title={t("console.teams.title")}
      />
      <ResourceKpis
        items={[
          { id: "total", label: t("console.teams.kpi.total"), value: (r) => r.length },
          {
            id: "active",
            label: t("console.teams.kpi.active"),
            value: (r) => r.filter((x) => x.team.status !== "archived").length,
          },
          {
            id: "full",
            label: t("console.teams.kpi.full"),
            value: (r) =>
              r.filter((x) => x.team.capacity !== null && x.athleteCount >= x.team.capacity).length,
          },
          {
            id: "noCoach",
            label: t("console.teams.kpi.noCoach"),
            warn: "warning",
            value: (r) => r.filter((x) => x.team.status !== "archived" && !x.headCoach).length,
          },
        ]}
        label={t("console.teams.kpi.label")}
        rows={teams.rows}
      />
      <ResourceTable
        ariaLabel={t("console.teams.title")}
        bulkActions={BULK}
        columns={columns}
        csvFilename="teams"
        empty={{
          title: t("console.empty.teams.title"),
          description: t("console.empty.teams.body"),
          illustration: "empty-schedule",
          action: (
            <Button size="sm" onPress={() => void navigate("/teams/new")}>
              {t("console.empty.teams.action")}
            </Button>
          ),
        }}
        filters={[
          {
            id: "sport",
            label: "Sport",
            allLabel: "All sports",
            options: sports.map((k) => ({ id: k, label: sport(k).name })),
            match: (r, v) => r.team.sportKey === v,
          },
          {
            id: "branch",
            label: "Branch",
            allLabel: "All branches",
            options: branches.map((b) => ({ id: b, label: b })),
            match: (r, v) => r.branchName === v,
          },
        ]}
        displayId={(r) => r.team.id}
        getRowId={(r) => r.team.id}
        initialSort={{ column: "name", direction: "ascending" }}
        resource={teams}
        rowActions={standardRowActions(teams, {
          t,
          label: (r) => r.team.name,
          onView: (r) => setOpenId(r.team.id),
        })}
        searchPlaceholder="Team, coach or branch"
        onView={(r) => setOpenId(r.team.id)}
      />
      {selected ? (
        <ResourceDetail
          isOpen
          actions={
            <>
              <TeamSummarise id={selected.team.id} name={selected.team.name} />
              <GatedButton module="M3" variant="secondary">
                Edit
              </GatedButton>
            </>
          }
          sections={[
            {
              title: "Squad",
              fields: [
                { label: "Sport", value: <SportTag sportKey={selected.team.sportKey} /> },
                { label: "Level", value: LEVEL_LABEL[selected.team.level] },
                { label: "Branch", value: selected.branchName },
                { label: "Head coach", value: selected.headCoach ?? "Unassigned" },
                {
                  label: "Roster",
                  value: (
                    <RosterMeter
                      capacity={selected.team.capacity}
                      count={selected.athleteCount}
                      label={selected.team.name}
                    />
                  ),
                },
                { label: "Attendance", value: percent(selected.attendanceRate) },
              ],
            },
            {
              title: "Next session",
              content: selected.nextEvent ? (
                <p className="text-sm">
                  <span className="font-semibold">{selected.nextEvent.event.title}</span>
                  <span className="type-small block text-muted">
                    {formatShortDate(selected.nextEvent.event.startsAt)} ·{" "}
                    {formatTimeRange(
                      selected.nextEvent.event.startsAt,
                      selected.nextEvent.event.endsAt,
                    )}{" "}
                    · {selected.nextEvent.event.venue}
                  </span>
                </p>
              ) : (
                <p className="type-small text-muted">Nothing scheduled.</p>
              ),
            },
          ]}
          record={{ type: "team", id: selected.team.id, history: "team" }}
          subtitle={`${selected.team.ageGroup} · ${selected.branchName}`}
          title={selected.team.name}
          onOpenChange={(o) => !o && setOpenId(null)}
        />
      ) : null}
    </div>
  );
}
