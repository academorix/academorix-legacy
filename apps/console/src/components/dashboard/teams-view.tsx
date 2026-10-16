import type { AdminTeamRow } from "@academorix/api";
import {
  useAdminSeasons,
  useAdminStaff,
  useSaveTeam,
  useSendBroadcast,
  useTenantContext,
} from "@academorix/api/react";
import { sport } from "@academorix/domain";
import { Archive, Bell, Eye, Pencil, PersonPlus } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { useT } from "@/lib/i18n";
import { notify } from "@/components/platform/notify";
import { ResourceKpis } from "@/components/platform";
import { useAllowed } from "./athletes/use-allowed";
import { AssignCoachSheet, type AssignCoachTarget } from "./bulk/assign-coach-sheet";
import { BulkMessageSheet, type MessageTarget } from "./bulk/bulk-message-sheet";
import { coachesOf, teamDraft } from "./bulk/coach-assignment";
import {
  errorMessage,
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type BulkAction,
  type ResourceColumn,
  type RowAction,
} from "./crud";
import { useConsoleList, type TeamRecord } from "./refine";
import { eventKindLabel, formatShortDate, formatTimeRange, percent } from "./format";
import { LEVEL_KEY } from "./labels";
import { SportTag } from "./programme";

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
  const t = useT();
  const fill = capacity ? Math.min(100, Math.round((count / capacity) * 100)) : 0;
  const full = capacity > 0 && count >= capacity;
  return (
    <span className="flex min-w-28 flex-col gap-1">
      <span className="type-data text-sm">
        <span className="font-semibold">{count}</span>
        <span className="text-muted"> / {capacity}</span>
        {full ? (
          <span className="ms-1.5 text-xs font-semibold text-warning">
            {t("console.enrollment.registrations.full")}
          </span>
        ) : null}
      </span>
      <span
        aria-label={t("console.teams.rosterOf", { label })}
        aria-valuemax={capacity}
        aria-valuemin={0}
        aria-valuenow={count}
        aria-valuetext={t("console.teams.roster.value", { count, capacity })}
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

/*
 * Teams (M3). Edit opens `/teams/:teamId/edit`; Archive, bulk Archive and bulk Assign coach
 * are `saveTeam` writes that keep each team's other coaches; Message families sends one team
 * broadcast per selected team (`messages.broadcast`, guardians + adult athletes). Buttons
 * follow the role matrix (useAllowed); the server still decides every write.
 */
export function TeamsView() {
  const t = useT();
  const list = useConsoleList<TeamRecord>("teams");
  const overlay = useTenantContext().data?.tenant.sports;
  const staff = useAdminStaff();
  const save = useSaveTeam();
  const broadcast = useSendBroadcast();
  const canEdit = useAllowed("branches", "edit");
  const canMessage = useAllowed("messages", "list");
  const teams = useResource<AdminTeamRow>({
    noun: t("console.teams.noun"),
    plural: t("console.teams.plural"),
    module: "M3",
    list,
  });
  const [assign, setAssign] = useState<AssignCoachTarget | null>(null);
  const [messaging, setMessaging] = useState<readonly MessageTarget[] | null>(null);
  const navigate = useNavigate();

  const rows = teams.rows ?? [];
  const sports = [...new Set(rows.map((r) => r.team.sportKey))];
  const branches = [...new Set(rows.map((r) => r.branchName))].sort();
  const seasons = useAdminSeasons();
  const seasonList = seasons.data?.seasons ?? [];
  const seasonNames = [
    ...new Set(
      rows
        .map((r) => seasonList.find((s) => s.season.id === r.team.seasonId)?.season.name)
        .filter(Boolean),
    ),
  ].sort();

  /** Archive through `saveTeam` (status `archived`), keeping the coaches. */
  const archive = async (sel: readonly AdminTeamRow[]) => {
    const failed: string[] = [];
    for (const row of sel.filter((r) => r.team.status !== "archived")) {
      try {
        await save.mutateAsync(
          teamDraft(row, coachesOf(row.team.id, staff.data ?? []), { status: "archived" }),
        );
      } catch (e) {
        failed.push(`${row.team.name}: ${errorMessage(e)}`);
      }
    }
    const ok = sel.length - failed.length;
    if (ok) notify.success(t("console.teams.archive.done", { count: ok }));
    if (failed.length)
      notify.danger(t("console.teams.archive.failed", { count: failed.length }), {
        description: failed.join("\n"),
      });
  };
  const archiveConfirm = (count: number) => ({
    title: t("console.teams.archive.title", { count }),
    body: t("console.teams.archive.body"),
    confirmLabel: t("console.teams.archive.confirm"),
  });
  const messageFamilies = (sel: readonly AdminTeamRow[]) =>
    setMessaging(
      sel.map((row) => ({
        id: row.team.id,
        label: row.team.name,
        send: (m) => broadcast.mutateAsync({ ...m, teamId: row.team.id }),
      })),
    );
  const edit = (r: AdminTeamRow) => void navigate(`/teams/${r.team.id}?mode=edit`);

  const bulkActions: BulkAction<AdminTeamRow>[] = [
    ...(canEdit
      ? [
          {
            id: "coach",
            label: t("console.teams.bulk.assignCoach"),
            icon: <PersonPlus aria-hidden className="size-4" />,
            onAction: (sel: readonly AdminTeamRow[]) => setAssign({ kind: "teams", teams: sel }),
          },
        ]
      : []),
    ...(canMessage
      ? [
          {
            id: "message",
            label: t("console.teams.bulk.messageFamilies"),
            icon: <Bell aria-hidden className="size-4" />,
            onAction: messageFamilies,
          },
        ]
      : []),
    ...(canEdit
      ? [
          {
            id: "archive",
            label: t("console.teams.archive.confirm"),
            tone: "danger" as const,
            onAction: archive,
            confirm: (sel: readonly AdminTeamRow[]) => archiveConfirm(sel.length),
          },
        ]
      : []),
  ];

  const rowActions: RowAction<AdminTeamRow>[] = [
    {
      id: "view",
      label: t("console.teams.action.view"),
      icon: <Eye aria-hidden className="size-4" />,
      onAction: (r) => void navigate(`/teams/${r.team.id}`),
    },
    ...(canEdit
      ? [
          {
            id: "edit",
            label: t("console.teams.action.edit"),
            icon: <Pencil aria-hidden className="size-4" />,
            onAction: edit,
          },
          {
            id: "archive",
            label: t("console.teams.archive.confirm"),
            tone: "danger" as const,
            icon: <Archive aria-hidden className="size-4" />,
            onAction: (r: AdminTeamRow) => archive([r]),
            confirm: () => archiveConfirm(1),
          },
        ]
      : []),
  ];

  const columns = useMemo<ResourceColumn<AdminTeamRow>[]>(
    () => [
      {
        id: "name",
        header: t("console.assistant.kind.team"),
        isPrimary: true,
        sortable: true,
        minWidth: 200,
        value: (r) => r.team.name,
        cell: (r) => (
          <span className="min-w-0">
            <span className="block font-semibold">
              <bdi dir="auto">{r.team.name}</bdi>
            </span>
            <span className="type-small block text-muted">
              {r.team.ageGroup} · {t(LEVEL_KEY[r.team.level])}
              {r.team.status === "archived" ? ` · ${t("console.labels.archivedSuffix")}` : ""}
            </span>
          </span>
        ),
      },
      {
        id: "sport",
        header: t("console.athletes.list.sport"),
        card: "subtitle",
        sortable: true,
        value: (r) => sport(r.team.sportKey).name,
        cell: (r) => <SportTag sportKey={r.team.sportKey} />,
      },
      {
        id: "branch",
        header: t("console.analytics.branches.branch"),
        sortable: true,
        card: "field",
        value: (r) => r.branchName,
      },
      {
        id: "season",
        header: t("console.athletes.rosters.season"),
        sortable: true,
        card: "field",
        value: (r) => seasonList.find((s) => s.season.id === r.team.seasonId)?.season.name ?? "",
        cell: (r) => {
          const seasonName = seasonList.find((s) => s.season.id === r.team.seasonId)?.season.name;
          return seasonName ? (
            <span className="text-sm">{seasonName}</span>
          ) : (
            <span className="text-muted">{t("console.teams.form.noSeason")}</span>
          );
        },
      },
      {
        id: "coach",
        header: t("console.onb.staff.role.head_coach"),
        sortable: true,
        card: "field",
        value: (r) => r.headCoach ?? "",
        cell: (r) =>
          r.headCoach ?? (
            <span className="text-muted">{t("console.care.safety.safeguarding.unassigned")}</span>
          ),
      },
      {
        id: "roster",
        header: t("console.athletes.rosters.roster"),
        sortable: true,
        value: (r) => r.athleteCount,
        cell: (r) => (
          <RosterMeter capacity={r.team.capacity} count={r.athleteCount} label={r.team.name} />
        ),
      },
      {
        id: "attendance",
        header: t("console.matches.col.attendance"),
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.attendanceRate,
        cell: (r) => percent(r.attendanceRate),
      },
      {
        id: "next",
        header: t("console.teams.nextSession"),
        sortable: true,
        value: (r) => r.nextEvent?.event.startsAt ?? "",
        cell: (r) =>
          r.nextEvent ? (
            <span className="text-sm">
              <span className="block">
                {eventKindLabel(r.nextEvent.event.kind, r.nextEvent.event.sportKey, overlay, t)}
              </span>
              <span className="type-data type-small text-muted">
                {formatShortDate(r.nextEvent.event.startsAt)} ·{" "}
                {formatTimeRange(r.nextEvent.event.startsAt, r.nextEvent.event.endsAt)}
              </span>
            </span>
          ) : (
            <span className="text-muted">{t("console.teams.noneScheduled")}</span>
          ),
      },
    ],
    [overlay, seasonList, t],
  );

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={teams.rows?.length}
        description={t("console.teams.description")}
        module="M3"
        primary={
          canEdit
            ? {
                label: t("console.teams.new"),
                module: "M3",
                onPress: () => void navigate("/teams/new"),
              }
            : undefined
        }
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
        bulkActions={bulkActions}
        columns={columns}
        csvFilename="teams"
        empty={{
          title: t("console.empty.teams.title"),
          description: t("console.empty.teams.body"),
          illustration: "empty-schedule",
          action: canEdit ? (
            <Button size="sm" onPress={() => void navigate("/teams/new")}>
              {t("console.empty.teams.action")}
            </Button>
          ) : undefined,
        }}
        filters={[
          {
            id: "sport",
            label: t("console.athletes.list.sport"),
            allLabel: t("console.staff.allSports"),
            options: sports.map((k) => ({ id: k, label: sport(k).name })),
            match: (r, v) => r.team.sportKey === v,
          },
          {
            id: "branch",
            label: t("console.analytics.branches.branch"),
            allLabel: t("console.teams.allBranches"),
            options: branches.map((b) => ({ id: b, label: b })),
            match: (r, v) => r.branchName === v,
          },
          {
            id: "season",
            label: t("console.athletes.rosters.season"),
            allLabel: t("console.teams.allSeasons"),
            options: seasonNames.filter(Boolean).map((s) => ({ id: s!, label: s! })),
            match: (r, v) => {
              const seasonName = seasonList.find((s) => s.season.id === r.team.seasonId)?.season
                .name;
              return seasonName === v;
            },
          },
        ]}
        displayId={(r) => r.team.id}
        getRowId={(r) => r.team.id}
        initialSort={{ column: "name", direction: "ascending" }}
        resource={teams}
        rowActions={rowActions}
        searchPlaceholder={t("console.teams.teamCoachOrBranch")}
        onView={(r) => void navigate(`/teams/${r.team.id}`)}
      />
      <AssignCoachSheet target={assign} onClose={() => setAssign(null)} />
      <BulkMessageSheet
        note={t("console.teams.message.note")}
        subtitle={t("console.teams.message.subtitle", { count: messaging?.length ?? 0 })}
        targets={messaging}
        title={t("console.teams.bulk.messageFamilies")}
        onClose={() => setMessaging(null)}
      />
    </div>
  );
}
