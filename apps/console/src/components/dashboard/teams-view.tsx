import type { AdminTeamRow } from "@academorix/api";
import {
  useAdminSeasons,
  useAdminStaff,
  useFlag,
  useSaveTeam,
  useSendBroadcast,
  useTenantContext,
} from "@academorix/api/react";
import { sport } from "@academorix/domain";
import {
  Archive,
  ArrowUpFromLine,
  Globe,
  Bell,
  Calendar,
  Eye,
  Pencil,
  PersonPlus,
  PencilToLine,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { FillMeter } from "@/components/platform/fill-meter";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { useT } from "@/lib/i18n";

import { notify } from "@/components/platform/notify";

import { useAllowed } from "./athletes/use-allowed";
import { AssignCoachSheet, type AssignCoachTarget } from "./bulk/assign-coach-sheet";
import { BulkMessageSheet, type MessageTarget } from "./bulk/bulk-message-sheet";
import { coachesOf, teamDraft } from "./bulk/coach-assignment";
import { RecordPagerControl } from "./drawer";
import { ChangeFieldSheet } from "./teams/change-field-sheet";
import { SetSeasonSheet } from "./teams/set-season-sheet";
import {
  errorMessage,
  ResourceDetail,
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type BulkAction,
  type ResourceColumn,
  type RowAction,
  ShortcutButton,
} from "./crud";
import { useOpenRecord } from "@/components/platform/records/use-open-record";

import { useAssistantContext } from "./assistant";
import { useConsoleList, type TeamRecord } from "./refine";
import { eventKindLabel, formatShortDate, formatTimeRange, percent } from "./format";
import { LEVEL_KEY } from "./labels";
import { SportTag } from "./programme";
import { ResourceKpis } from "@/components/platform";
import { TeamWebsiteSwitches } from "@/components/website/results-team-site";
import { ShownOnWebsite } from "@/components/website/shown-on-website";
import { useAllOfLevel } from "@academorix/tenancy";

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
  const full = capacity > 0 && count >= capacity;
  return (
    <span className="flex min-w-28 flex-col gap-1">
      <span className="type-data type-small">
        <span className="font-semibold">{count}</span>
        <span className="text-muted"> / {capacity}</span>
        {full ? (
          <span className="ms-1.5 type-caption font-semibold text-warning">
            {t("console.enrollment.registrations.full")}
          </span>
        ) : null}
      </span>
      <FillMeter
        label={t("console.teams.rosterOf", { label })}
        max={capacity}
        tone={full ? "warning" : "mark"}
        value={count}
        valueText={t("console.teams.roster.value", { count, capacity })}
      />
    </span>
  );
}

/**
 * The open team as assistant context. No "✨ Summarise" chip: the chat has no team facts to
 * answer from (AI phase 0), so it is not offered.
 */
function TeamSummarise({ id, name }: { id: string; name: string }) {
  useAssistantContext({ kind: "team", recordId: id, label: name });
  return null;
}

/*
 * Teams (M3). Edit opens `/teams/:teamId/edit`; Archive, bulk Archive and bulk Assign coach
 * are `saveTeam` writes that keep each team's other coaches; Message families sends one team
 * broadcast per selected team (`messages.broadcast`, guardians + adult athletes). Buttons
 * follow the role matrix (useAllowed); the server still decides every write.
 */
export function TeamsView() {
  const t = useT();
  const allOf = useAllOfLevel();
  const list = useConsoleList<TeamRecord>("teams");
  const websiteOn = useFlag("sites.builder");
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
  // `?open=<team id>` opens a team's drawer (record links, ⌘K, QR codes).
  const [, setOpenId, selected] = useOpenRecord(teams.rows, (r) => r.team.id);
  const [assign, setAssign] = useState<AssignCoachTarget | null>(null);
  const [messaging, setMessaging] = useState<readonly MessageTarget[] | null>(null);
  const [seasonFor, setSeasonFor] = useState<readonly AdminTeamRow[] | null>(null);
  const [fieldFor, setFieldFor] = useState<readonly AdminTeamRow[] | null>(null);
  const navigate = useNavigate();

  const rows = teams.rows ?? [];
  const sports = [...new Set(rows.map((r) => r.team.sportKey))];
  const branches = [...new Set(rows.map((r) => r.branchName))].sort();
  const seasons = useAdminSeasons();
  const seasonName = useMemo(
    () => new Map(seasons.data?.seasons.map((s) => [s.season.id, s.season.name] as const)),
    [seasons.data],
  );
  const seasonIds = [...new Set(rows.flatMap((r) => (r.team.seasonId ? [r.team.seasonId] : [])))];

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
  const edit = (r: AdminTeamRow) => void navigate(`/teams/${r.team.id}/edit`);

  const bulkActions: BulkAction<AdminTeamRow>[] = [
    ...(canEdit
      ? [
          {
            id: "coach",
            label: t("console.teams.bulk.assignCoach"),
            icon: <PersonPlus aria-hidden className="size-4" />,
            onAction: (sel: readonly AdminTeamRow[]) => setAssign({ kind: "teams", teams: sel }),
          },
          // T19: one season for every selected team (`setTeamsSeason`; the server decides).
          {
            id: "season",
            label: t("console.teams.bulk.setSeason"),
            icon: <Calendar aria-hidden className="size-4" />,
            onAction: (sel: readonly AdminTeamRow[]) => setSeasonFor(sel),
          },
          // T19: one field (head coach, age group, level, capacity) for every selected team.
          {
            id: "field",
            label: t("console.teams.bulk.changeField"),
            icon: <PencilToLine aria-hidden className="size-4" />,
            onAction: (sel: readonly AdminTeamRow[]) => setFieldFor(sel),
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
      onAction: (r) => setOpenId(r.team.id),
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
            <ShownOnWebsite className="mt-1" id={r.team.id} kind="team" />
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
        value: (r) => (r.team.seasonId && seasonName.get(r.team.seasonId)) || "",
        cell: (r) => {
          const name = r.team.seasonId && seasonName.get(r.team.seasonId);
          return name || <span className="text-muted">{t("console.teams.form.noSeason")}</span>;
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
            <span className="type-small">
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
    [overlay, seasonName, t],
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
                coachMark: "addTeam",
                guideId: "teams.new",
                onPress: () => void navigate("/teams/new"),
              }
            : undefined
        }
        secondary={
          websiteOn || canEdit ? (
            <>
              {websiteOn ? (
                // Which teams the website shows, and what of each (board TeamWebsiteSwitches).
                <Button
                  className="max-sm:flex-1"
                  variant="secondary"
                  onPress={() => void navigate("/teams/website")}
                >
                  <Globe aria-hidden className="size-4" />
                  {t("console.website.teams.open")}
                </Button>
              ) : null}
              {canEdit ? (
                <ShortcutButton
                  shortcut="pageImport"
                  className="max-sm:flex-1"
                  variant="secondary"
                  onPress={() => void navigate("/teams/import")}
                >
                  <ArrowUpFromLine aria-hidden className="size-4" />
                  {t("console.teams.import.action")}
                </ShortcutButton>
              ) : null}
            </>
          ) : undefined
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
            allLabel: allOf("branch", t("console.teams.allBranches")),
            options: branches.map((b) => ({ id: b, label: b })),
            match: (r, v) => r.branchName === v,
          },
          {
            id: "season",
            label: t("console.athletes.rosters.season"),
            allLabel: t("console.teams.allSeasons"),
            options: seasonIds.map((id) => ({ id, label: seasonName.get(id) ?? id })),
            match: (r, v) => r.team.seasonId === v,
          },
        ]}
        displayId={(r) => r.team.id}
        getRowId={(r) => r.team.id}
        initialSort={{ column: "name", direction: "ascending" }}
        resource={teams}
        rowActions={rowActions}
        searchPlaceholder={t("console.teams.teamCoachOrBranch")}
        onView={(r) => setOpenId(r.team.id)}
      />
      {selected ? (
        <ResourceDetail
          isOpen
          actions={
            <>
              <TeamSummarise id={selected.team.id} name={selected.team.name} />
              {canEdit ? (
                <Button variant="secondary" onPress={() => edit(selected)}>
                  <Pencil aria-hidden className="size-4" />
                  {t("console.teams.action.edit")}
                </Button>
              ) : null}
            </>
          }
          sections={[
            {
              title: t("console.studio.roster.squad"),
              fields: [
                {
                  label: t("console.athletes.list.sport"),
                  value: <SportTag sportKey={selected.team.sportKey} />,
                },
                {
                  label: t("console.care.safety.settings.level"),
                  value: t(LEVEL_KEY[selected.team.level]),
                },
                { label: t("console.analytics.branches.branch"), value: selected.branchName },
                {
                  label: t("console.onb.staff.role.head_coach"),
                  value: selected.headCoach ?? t("console.labels.unassigned"),
                },
                {
                  label: t("console.athletes.rosters.roster"),
                  value: (
                    <RosterMeter
                      capacity={selected.team.capacity}
                      count={selected.athleteCount}
                      label={selected.team.name}
                    />
                  ),
                },
                {
                  label: t("console.matches.col.attendance"),
                  value: percent(selected.attendanceRate),
                },
              ],
            },
            // The team's website switches (canvas EditorResults "On the team's page",
            // EditorLiveSection "The team page in the console"): shown on the website, as what
            // and where, results and scores. Nothing while the website editor is off.
            ...(websiteOn
              ? [
                  {
                    title: t("console.siteReferences.section"),
                    content: <TeamWebsiteSwitches teamId={selected.team.id} />,
                  },
                ]
              : []),
            {
              title: t("console.teams.nextSession"),
              content: selected.nextEvent ? (
                <p className="type-small">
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
                <p className="type-small text-muted">
                  {t("console.studio.dashboard.nothingScheduled")}
                </p>
              ),
            },
          ]}
          headerActions={
            <RecordPagerControl spec={{ list: "teams", id: selected.team.id, onMove: setOpenId }} />
          }
          record={{ type: "team", id: selected.team.id, history: "team" }}
          subtitle={`${selected.team.ageGroup} · ${selected.branchName}`}
          title={selected.team.name}
          onOpenChange={(o) => !o && setOpenId(null)}
        />
      ) : null}
      <AssignCoachSheet target={assign} onClose={() => setAssign(null)} />
      <SetSeasonSheet teams={seasonFor} onClose={() => setSeasonFor(null)} />
      <ChangeFieldSheet teams={fieldFor} onClose={() => setFieldFor(null)} />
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
