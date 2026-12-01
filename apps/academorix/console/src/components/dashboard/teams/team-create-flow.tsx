import type { AdminSeasonList, AdminStaffRow, AdminTeamRow } from "@academorix/api";
import {
  useAdminSeasons,
  useAdminStaff,
  useAdminTeams,
  useSaveTeam,
  useTenantContext,
} from "@academorix/api/react";
import { sport, type Id, type SportKey, type TeamLevel } from "@academorix/domain";
import { useEffect, useState } from "react";
import { useParams } from "react-router";

import {
  clearTeamNameHandOff,
  peekTeamNameHandOff,
  type TeamNamePrefill,
} from "@/components/platform/command-center/form-handoff";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { coachesOf, teamDraft, withCoach } from "../bulk";
import { useRouteRecordMove } from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { LEVEL_KEY } from "../labels";
import { isBranch } from "../tenancy/scope-picker";
import { fieldHelp } from "../help/registry";

/*
 * Teams → New team (`/teams/new`) and Edit team (`/teams/:teamId/edit`): a real `saveTeam`
 * (no `teamId` = a new team node under the branch; `teams.create` on that branch, checked by
 * the server). Branch, season, sport, age group, level, capacity and the head coach. An edit
 * keeps the branch (a team doesn't move branches) and every other coach on the team.
 */

type T = ReturnType<typeof useT>;

interface TeamValues extends Record<string, unknown> {
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
  capacity: number | null;
  branchScopeId: string;
  seasonId: string;
  headCoachStaffId: string;
  idempotencyKey: string;
}

interface TeamFlowData {
  sports: readonly SportKey[];
  seasons: AdminSeasonList["seasons"];
  staff: readonly AdminStaffRow[];
  /** Edit: the team being edited. */
  team?: AdminTeamRow;
}

const LEVELS = Object.keys(LEVEL_KEY) as TeamLevel[];
const asLevel = (v: string): TeamLevel => LEVELS.find((l) => l === v) ?? "development";

/** `prefill`: a name typed in ⌘K ("New team: “U12 Falcons”", K1); the new team starts from it. */
const makeTeamFlow = (t: T, edit: boolean, prefill: TeamNamePrefill | null = null) =>
  defineCreateFlow<TeamValues, TeamFlowData>({
    id: edit ? "m3.team.edit" : "m3.team",
    // Access: `structure.edit` (the `branches` policy) — `teams` has no write policy in
    // @academorix/iam yet; the server checks `teams.create` on the branch either way.
    resource: "branches",
    tier: "drawer",
    module: "M3",
    title: edit ? t("console.teams.edit.title") : t("console.athletes.transfer.newTeam"),
    description: edit
      ? t("console.teams.edit.description")
      : t("console.teams.teamCreateFlow.aSquadOrClassIn"),
    submitLabel: edit ? t("console.teams.edit.submit") : t("console.teams.teamCreateFlow.submit"),
    review: false,
    draft: false,
    initialValues: (d) => {
      const row = d.team;
      return {
        name: row?.team.name ?? prefill?.name ?? "",
        sportKey: row?.team.sportKey ?? (d.sports.length === 1 ? d.sports[0]! : ""),
        ageGroup: row?.team.ageGroup ?? "",
        level: row?.team.level ?? "development",
        capacity: row?.team.capacity ?? 18,
        branchScopeId: row?.team.branchScopeId ?? "",
        seasonId: row
          ? row.team.seasonId || ""
          : (d.seasons.find((s) => s.season.status === "active")?.season.id ?? ""),
        headCoachStaffId: row
          ? (coachesOf(row.team.id, d.staff).find((c) => c.role === "head_coach")?.staffId ?? "")
          : "",
        idempotencyKey: crypto.randomUUID(),
      };
    },
    steps: [
      {
        id: "details",
        title: t("console.goals.fact.description"),
        fields: (d) => [
          {
            name: "name",
            label: t("marketing.field.team_name"),
            kind: "text",
            required: true,
            placeholder: t("console.teams.form.namePlaceholder"),
            // T17: name and branch take the full row; the six fields below pair up, so the
            // grid has no lone field (edit hides the branch: a team doesn't move branches).
            wide: true,
          },
          {
            name: "branchScopeId",
            label: t("console.analytics.branches.branch"),
            kind: "scope",
            required: !edit,
            allow: isBranch,
            hidden: () => edit,
            wide: true,
          },
          {
            name: "sportKey",
            label: t("console.athletes.list.sport"),
            kind: "select",
            required: true,
            options: d.sports.map((k) => ({ id: k, label: sport(k).name })),
          },
          {
            name: "ageGroup",
            label: t("console.athletes.register.ageGroup"),
            kind: "text",
            required: true,
            placeholder: t("console.teams.form.ageGroupPlaceholder"),
          },
          {
            name: "level",
            help: fieldHelp("newTeam", "level"),
            label: t("console.care.safety.settings.level"),
            kind: "select",
            required: true,
            options: LEVELS.map((l) => ({ id: l, label: t(LEVEL_KEY[l]) })),
          },
          {
            name: "capacity",
            label: t("console.rest.facilities.col.capacity"),
            kind: "number",
            min: 1,
            max: 200,
            required: true,
          },
          {
            name: "seasonId",
            help: fieldHelp("newTeam", "season"),
            label: t("console.athletes.rosters.season"),
            kind: "select",
            options: [
              { id: "", label: t("console.teams.teamCreateFlow.noSeason") },
              ...d.seasons
                .filter(
                  (s) =>
                    s.season.status === "active" ||
                    s.season.status === "upcoming" ||
                    s.season.id === d.team?.team.seasonId,
                )
                .map((s) => ({ id: s.season.id, label: s.season.name })),
            ],
          },
          {
            name: "headCoachStaffId",
            help: fieldHelp("newTeam", "headCoach"),
            label: t("console.onb.staff.role.head_coach"),
            kind: "select",
            options: [
              { id: "", label: t("console.teams.teamCreateFlow.assignLater") },
              ...d.staff.map((r) => ({ id: r.staff.id, label: r.staff.displayName })),
            ],
          },
        ],
        validate: (v): Record<string, string> => {
          const e: Record<string, string> = {};
          if (!v.name.trim()) e.name = t("console.teams.teamCreateFlow.nameTeam");
          if (!v.sportKey) e.sportKey = t("console.teams.teamCreateFlow.chooseSport");
          if (!v.ageGroup.trim()) e.ageGroup = t("console.teams.teamCreateFlow.enterAgeGroup");
          if (!edit && !v.branchScopeId)
            e.branchScopeId = t("console.teams.teamCreateFlow.chooseBranch");
          if (!v.capacity || v.capacity < 1 || v.capacity > 200)
            e.capacity = t("console.teams.teamCreateFlow.capacityRange");
          return e;
        },
      },
    ],
  });

function useTeamFlowData(team?: AdminTeamRow): TeamFlowData | undefined {
  const sports = useTenantContext().data?.tenant.sports;
  const seasons = useAdminSeasons();
  const staff = useAdminStaff();
  return sports && seasons.data && staff.data
    ? {
        sports: sports.filter((s) => s.enabled).map((s) => s.sportKey),
        seasons: seasons.data.seasons,
        staff: staff.data,
        team,
      }
    : undefined;
}

export function TeamCreateRoute() {
  const t = useT();
  const save = useSaveTeam();
  const data = useTeamFlowData();
  // A name typed in ⌘K, read once when the form opens (then forgotten).
  const [prefill] = useState(() => peekTeamNameHandOff());
  useEffect(() => clearTeamNameHandOff(), []);
  return (
    <CreateFlow
      data={data}
      flow={makeTeamFlow(t, false, prefill)}
      onSubmit={async (v) => {
        const sportKey = data?.sports.find((k) => k === v.sportKey);
        if (!sportKey) throw new Error(t("console.teams.teamCreateFlow.chooseSport"));
        const team = await save.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          branchScopeId: v.branchScopeId as Id<"scope">,
          seasonId: v.seasonId ? (v.seasonId as Id<"season">) : null,
          name: v.name.trim(),
          sportKey,
          ageGroup: v.ageGroup.trim(),
          level: asLevel(v.level),
          capacity: Number(v.capacity),
          coaches: v.headCoachStaffId
            ? [{ staffId: v.headCoachStaffId as Id<"staff">, role: "head_coach" }]
            : [],
        });
        notify.success(t("console.teams.teamCreateFlow.created"), { description: team.name });
        return { to: "/teams" };
      }}
    />
  );
}

export function TeamEditRoute() {
  const t = useT();
  const { teamId } = useParams();
  const teams = useAdminTeams();
  const save = useSaveTeam();
  const row = teams.data?.find((r) => r.team.id === teamId);
  const data = useTeamFlowData(row);
  const move = useRouteRecordMove(teamId);
  return (
    <CreateFlow
      data={row ? data : undefined}
      flow={makeTeamFlow(t, true)}
      // Previous / next and "Save and next" through the Teams list as filtered and sorted (T18).
      pager={{ list: "teams", id: teamId, onMove: move }}
      prev="/teams"
      recordKey={teamId}
      subtitle={row?.team.name}
      onSubmit={async (v) => {
        if (!row || !data) return;
        const sportKey = data.sports.find((k) => k === v.sportKey) ?? row.team.sportKey;
        const current = coachesOf(row.team.id, data.staff);
        const head = current.find((c) => c.role === "head_coach");
        const coaches = v.headCoachStaffId
          ? withCoach(current, v.headCoachStaffId as Id<"staff">, "head_coach")
          : current.filter((c) => c.staffId !== head?.staffId);
        const team = await save.mutateAsync({
          ...teamDraft(row, coaches, {
            seasonId: v.seasonId ? (v.seasonId as Id<"season">) : null,
            name: v.name.trim(),
            sportKey,
            ageGroup: v.ageGroup.trim(),
            level: asLevel(v.level),
            capacity: Number(v.capacity),
          }),
          idempotencyKey: v.idempotencyKey,
        });
        notify.success(t("console.teams.edit.done"), { description: team.name });
        return { to: "/teams" };
      }}
    />
  );
}
