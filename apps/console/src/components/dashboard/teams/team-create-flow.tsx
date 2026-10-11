import type { AdminSeasonList, AdminStaffRow, AdminTeamRow } from "@academorix/api";
import {
  useAdminSeasons,
  useAdminStaff,
  useAdminTeams,
  useSaveTeam,
  useTenantContext,
} from "@academorix/api/react";
import { sport, type Id, type SportKey, type TeamLevel } from "@academorix/domain";
import { useParams } from "react-router";

import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { coachesOf, teamDraft, withCoach } from "../bulk/coach-assignment";
import { CreateFlow, defineCreateFlow } from "../flows";
import { LEVEL_LABEL } from "../labels";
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

const LEVELS = Object.keys(LEVEL_LABEL) as TeamLevel[];
const asLevel = (v: string): TeamLevel => LEVELS.find((l) => l === v) ?? "development";

const makeTeamFlow = (t: T, edit: boolean) =>
  defineCreateFlow<TeamValues, TeamFlowData>({
    id: edit ? "m3.team.edit" : "m3.team",
    // Access: `structure.edit` (the `branches` policy) — `teams` has no write policy in
    // @academorix/iam yet; the server checks `teams.create` on the branch either way.
    resource: "branches",
    tier: "drawer",
    module: "M3",
    title: edit ? t("console.teams.edit.title") : t("console.teams.create.title"),
    description: edit ? t("console.teams.edit.description") : t("console.teams.create.description"),
    submitLabel: edit ? t("console.teams.edit.submit") : t("console.teams.create.submit"),
    review: false,
    draft: false,
    initialValues: (d) => {
      const row = d.team;
      return {
        name: row?.team.name ?? "",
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
        title: t("console.teams.form.details"),
        fields: (d) => [
          {
            name: "name",
            label: t("console.teams.form.name"),
            kind: "text",
            required: true,
            placeholder: t("console.teams.form.namePlaceholder"),
          },
          {
            name: "sportKey",
            label: t("console.teams.form.sport"),
            kind: "select",
            required: true,
            options: d.sports.map((k) => ({ id: k, label: sport(k).name })),
          },
          {
            name: "ageGroup",
            label: t("console.teams.form.ageGroup"),
            kind: "text",
            required: true,
            placeholder: t("console.teams.form.ageGroupPlaceholder"),
          },
          {
            name: "level",
            help: fieldHelp("newTeam", "level"),
            label: t("console.teams.form.level"),
            kind: "select",
            required: true,
            options: LEVELS.map((l) => ({ id: l, label: t(`mobile.labels.level.${l}`) })),
          },
          {
            name: "capacity",
            label: t("console.teams.form.capacity"),
            kind: "number",
            min: 1,
            max: 200,
            required: true,
          },
          {
            name: "branchScopeId",
            label: t("console.teams.form.branch"),
            kind: "scope",
            required: !edit,
            allow: isBranch,
            hidden: () => edit,
          },
          {
            name: "seasonId",
            help: fieldHelp("newTeam", "season"),
            label: t("console.teams.form.season"),
            kind: "select",
            options: [
              { id: "", label: t("console.teams.form.noSeason") },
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
            label: t("console.teams.form.headCoach"),
            kind: "select",
            options: [
              { id: "", label: t("console.teams.form.assignLater") },
              ...d.staff.map((r) => ({ id: r.staff.id, label: r.staff.displayName })),
            ],
          },
        ],
        validate: (v): Record<string, string> => {
          const e: Record<string, string> = {};
          if (!v.name.trim()) e.name = t("console.teams.form.nameRequired");
          if (!v.sportKey) e.sportKey = t("console.teams.form.sportRequired");
          if (!v.ageGroup.trim()) e.ageGroup = t("console.teams.form.ageGroupRequired");
          if (!edit && !v.branchScopeId) e.branchScopeId = t("console.teams.form.branchRequired");
          if (!v.capacity || v.capacity < 1 || v.capacity > 200)
            e.capacity = t("console.teams.form.capacityRange");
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
  return (
    <CreateFlow
      data={data}
      flow={makeTeamFlow(t, false)}
      onSubmit={async (v) => {
        const sportKey = data?.sports.find((k) => k === v.sportKey);
        if (!sportKey) throw new Error(t("console.teams.form.sportRequired"));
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
        notify.success(t("console.teams.create.done"), { description: team.name });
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
  return (
    <CreateFlow
      data={row ? data : undefined}
      flow={makeTeamFlow(t, true)}
      prev="/teams"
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
