import type { AdminTeamRow } from "@academorix/api";
import {
  useAdminSeasons,
  useAdminStaff,
  useSaveTeam,
  useSendBroadcast,
  useTenantContext,
} from "@academorix/api/react";
import { sport } from "@academorix/domain";
import {
  Archive,
  ArrowUpFromLine,
  Bell,
  Calendar,
  Eye,
  Pencil,
  PersonPlus,
  PencilToLine,
} from "@gravity-ui/icons";
import { Button, Tooltip } from "@heroui/react";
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
import { recordMenu } from "./athletes/record-menu";
import { TeamRecord as TeamRecordDrawer } from "./teams/team-record";
import { ChangeFieldSheet } from "./teams/change-field-sheet";
import { SetSeasonSheet } from "./teams/set-season-sheet";
import {
  errorMessage,
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type ResourceColumn,
} from "./crud";
import { SHORTCUTS } from "@/components/platform/command-center/shortcuts";
import { useOpenRecord } from "@/components/platform/records/use-open-record";

import { useAssistantContext } from "./assistant";
import { useConsoleList, type TeamRecord } from "./refine";
import { eventKindLabel, formatShortDate, formatTimeRange, percent } from "./format";
import { LEVEL_KEY } from "./labels";
import { SportTag } from "./programme";
import {
  ActionButton,
  placeActions,
  ResourceKpis,
  useActionRunner,
  useDeclareActions,
  type ActionDef,
} from "@/components/platform";
import { ShownOnWebsite } from "@/components/website/shown-on-website";
import { useAllOfLevel } from "@academorix/tenancy";

/**
 * A name that ends in an ellipsis on one line, the full text on hover (ui.md: names truncate at
 * their end with the full text available; the text itself stays in the page for screen readers).
 */
function Cut({ children, className }: { children: string; className?: string }) {
  return (
    <Tooltip delay={400}>
      <Tooltip.Trigger className={`block min-w-0 truncate ${className ?? ""}`}>
        <bdi dir="auto">{children}</bdi>
      </Tooltip.Trigger>
      <Tooltip.Content placement="top">{children}</Tooltip.Content>
    </Tooltip>
  );
}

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
function TeamSummarise({ id, name }: { id: string | null; name: string }) {
  useAssistantContext(id ? { kind: "team", recordId: id, label: name } : null);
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

  // The team list's actions, declared once (the action system, R1-11): the page buttons, the
  // row menu, the bulk bar, the open team's menu and the command centre all read this list. The
  // server still decides each write; `allowed` only hides what the role matrix already refuses.
  const runner = useActionRunner();
  const actionDefs: ActionDef<AdminTeamRow>[] = [
    {
      id: "new",
      label: t("console.teams.new"),
      needs: "nothing",
      cost: "free",
      creates: "teams",
      allowed: canEdit,
      shortcut: SHORTCUTS.pageCreate,
      run: () => void navigate("/teams/new"),
    },
    {
      id: "import",
      label: t("console.teams.import.action"),
      icon: <ArrowUpFromLine aria-hidden className="size-4" />,
      needs: "nothing",
      cost: "free",
      allowed: canEdit,
      shortcut: SHORTCUTS.pageImport,
      run: () => void navigate("/teams/import"),
    },
    {
      id: "view",
      label: t("console.teams.action.view"),
      icon: <Eye aria-hidden className="size-4" />,
      needs: "one",
      spots: ["row"],
      cost: "free",
      run: ([r]) => setOpenId(r!.team.id),
    },
    {
      id: "edit",
      label: t("console.teams.action.edit"),
      icon: <Pencil aria-hidden className="size-4" />,
      needs: "one",
      spots: ["row", "record"],
      cost: "free",
      collects: true,
      allowed: canEdit,
      run: ([r]) => edit(r!),
    },
    {
      id: "coach",
      label: t("console.teams.bulk.assignCoach"),
      icon: <PersonPlus aria-hidden className="size-4" />,
      needs: "many",
      spots: ["bulk", "record"],
      cost: "free",
      collects: true,
      allowed: canEdit,
      run: (sel) => setAssign({ kind: "teams", teams: sel }),
    },
    {
      // T19: one season for every selected team (`setTeamsSeason`; the server decides).
      id: "season",
      label: t("console.teams.bulk.setSeason"),
      icon: <Calendar aria-hidden className="size-4" />,
      needs: "many",
      spots: ["bulk", "record"],
      cost: "free",
      collects: true,
      allowed: canEdit,
      run: (sel) => setSeasonFor(sel),
    },
    {
      // T19: one field (head coach, age group, level, capacity) for every selected team.
      id: "field",
      label: t("console.teams.bulk.changeField"),
      icon: <PencilToLine aria-hidden className="size-4" />,
      needs: "many",
      spots: ["bulk"],
      cost: "free",
      collects: true,
      allowed: canEdit,
      run: (sel) => setFieldFor(sel),
    },
    {
      id: "message",
      label: t("console.teams.bulk.messageFamilies"),
      icon: <Bell aria-hidden className="size-4" />,
      needs: "many",
      spots: ["bulk", "record"],
      // Opens the message composer, which asks before anything is sent.
      cost: "free",
      collects: true,
      allowed: canMessage,
      run: (sel) => messageFamilies(sel),
    },
    {
      id: "archive",
      label: t("console.teams.archive.confirm"),
      icon: <Archive aria-hidden className="size-4" />,
      needs: "many",
      spots: ["row", "bulk", "record"],
      // Reversible: an archived team is put back by editing its status.
      cost: "reversible",
      tone: "danger",
      allowed: canEdit,
      appliesTo: (r) => r.team.status !== "archived",
      confirm: (sel) => archiveConfirm(sel.length),
      subject: (sel) => (sel.length === 1 ? (sel[0]?.team.name ?? "") : String(sel.length)),
      run: (sel) => archive(sel),
    },
  ];
  useDeclareActions(t("console.actions.pageHeading"), actionDefs, runner);
  const pageActions = placeActions(actionDefs, "page");
  const newAction = pageActions.find((p) => p.id === "new");
  const importAction = pageActions.find((p) => p.id === "import");

  const columns = useMemo<ResourceColumn<AdminTeamRow>[]>(
    () => [
      {
        id: "name",
        header: t("console.assistant.kind.team"),
        isPrimary: true,
        sortable: true,
        minWidth: 176,
        value: (r) => r.team.name,
        cell: (r) => (
          <span className="block min-w-0">
            <Cut className="font-semibold">{r.team.name}</Cut>
            <Cut className="type-small text-muted">
              {`${r.team.ageGroup} · ${t(LEVEL_KEY[r.team.level])}${
                r.team.status === "archived" ? ` · ${t("console.labels.archivedSuffix")}` : ""
              }`}
            </Cut>
            <ShownOnWebsite className="mt-1" id={r.team.id} kind="team" />
          </span>
        ),
      },
      {
        id: "sport",
        header: t("console.athletes.list.sport"),
        card: "subtitle",
        sortable: true,
        // The tag's own width plus the cell's 24 px of padding, so it never reaches the next cell.
        minWidth: 124,
        value: (r) => sport(r.team.sportKey).name,
        cell: (r) => <SportTag sportKey={r.team.sportKey} />,
      },
      {
        id: "branch",
        header: t("console.analytics.branches.branch"),
        sortable: true,
        card: "field",
        minWidth: 120,
        value: (r) => r.branchName,
        cell: (r) => <Cut>{r.branchName}</Cut>,
      },
      {
        id: "season",
        header: t("console.athletes.rosters.season"),
        sortable: true,
        card: "field",
        minWidth: 112,
        // The season has its own filter; the Columns popover turns the column on, so the row
        // keeps room for the figures people scan.
        defaultHidden: true,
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
        minWidth: 112,
        value: (r) => r.headCoach ?? "",
        cell: (r) =>
          r.headCoach ? (
            <Cut>{r.headCoach}</Cut>
          ) : (
            <span className="text-muted">{t("console.care.safety.safeguarding.unassigned")}</span>
          ),
      },
      {
        id: "roster",
        header: t("console.athletes.rosters.roster"),
        sortable: true,
        minWidth: 108,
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
        // The header is one word of caps with the sort mark: wider than its figures.
        minWidth: 116,
        value: (r) => r.attendanceRate,
        cell: (r) => percent(r.attendanceRate),
      },
      {
        id: "next",
        header: t("console.teams.nextSession"),
        sortable: true,
        minWidth: 156,
        value: (r) => r.nextEvent?.event.startsAt ?? "",
        cell: (r) =>
          r.nextEvent ? (
            <span className="type-small block min-w-0">
              <Cut>
                {eventKindLabel(r.nextEvent.event.kind, r.nextEvent.event.sportKey, overlay, t)}
              </Cut>
              <span className="type-data type-small block whitespace-nowrap text-muted">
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
          newAction
            ? {
                label: newAction.label,
                module: "M3",
                coachMark: "addTeam",
                guideId: "teams.new",
                onPress: () => void runner.run(newAction, [], { spot: "page" }),
              }
            : undefined
        }
        secondary={
          importAction ? (
            <ActionButton
              className="max-sm:flex-1"
              placed={importAction}
              runner={runner}
              spot="page"
              variant="secondary"
            />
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
        actions={{ defs: actionDefs, runner }}
        ariaLabel={t("console.teams.title")}
        columns={columns}
        csvFilename="teams"
        empty={{
          title: t("console.empty.teams.title"),
          description: t("console.empty.teams.body"),
          illustration: "empty-schedule",
          action: newAction ? (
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
        searchPlaceholder={t("console.teams.teamCoachOrBranch")}
        onView={(r) => setOpenId(r.team.id)}
      />
      {selected ? (
        <TeamRecordDrawer
          menu={
            recordMenu({
              defs: actionDefs,
              label: t("console.people360.actions", { name: selected.team.name }),
              record: selected,
              runner,
            }).node
          }
          pager={
            <RecordPagerControl spec={{ list: "teams", id: selected.team.id, onMove: setOpenId }} />
          }
          row={selected}
          onClose={() => setOpenId(null)}
        />
      ) : null}
      <TeamSummarise id={selected?.team.id ?? null} name={selected?.team.name ?? ""} />
      {runner.host}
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
