import { useT } from "@/lib/i18n";
import type { AdminSeasonList, AdminStaffRow } from "@academorix/api";
import {
  useAdminSeasons,
  useAdminStaff,
  useSaveTeam,
  useTenantContext,
} from "@academorix/api/react";
import { sport, type Id, type SportKey, type TeamLevel } from "@academorix/domain";
import { useMemo } from "react";
import { notify } from "@/components/platform/notify";

import { CreateFlow, defineCreateFlow } from "../flows";
import { LEVEL_KEY } from "../labels";
import { isBranch } from "../tenancy/scope-picker";
import { fieldHelp } from "../help/registry";

/*
 * Teams → New team (`/teams/new`): a real `saveTeam` (no `teamId` = a new team node under the
 * branch; `teams.create` on that branch, checked by the server). Branch, season, sport, age
 * group, level, capacity and an optional head coach. Writes go through `useSaveTeam`.
 */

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
}

const LEVELS = Object.keys(LEVEL_KEY) as TeamLevel[];
const asLevel = (v: string): TeamLevel => LEVELS.find((l) => l === v) ?? "development";

type Translate = ReturnType<typeof useT>;

const teamFlow = (t: Translate) =>
  defineCreateFlow<TeamValues, TeamFlowData>({
    id: "m3.team",
    // Access: `structure.edit` (the `branches` policy) — `teams` has no write policy in
    // @academorix/iam yet; the server checks `teams.create` on the branch either way.
    resource: "branches",
    tier: "drawer",
    module: "M3",
    title: t("console.athletes.transfer.newTeam"),
    description: t("console.teams.teamCreateFlow.aSquadOrClassIn"),
    submitLabel: t("console.teams.teamCreateFlow.submit"),
    review: false,
    draft: false,
    initialValues: (d) => ({
      name: "",
      sportKey: d.sports.length === 1 ? d.sports[0]! : "",
      ageGroup: "",
      level: "development",
      capacity: 18,
      branchScopeId: "",
      seasonId: d.seasons.find((s) => s.season.status === "active")?.season.id ?? "",
      headCoachStaffId: "",
      idempotencyKey: crypto.randomUUID(),
    }),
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
            placeholder: "U10 Boys", // i18n-ignore: example value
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
            placeholder: "U10",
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
            name: "branchScopeId",
            label: t("console.analytics.branches.branch"),
            kind: "scope",
            required: true,
            allow: isBranch,
          },
          {
            name: "seasonId",
            help: fieldHelp("newTeam", "season"),
            label: t("console.athletes.rosters.season"),
            kind: "select",
            options: [
              { id: "", label: t("console.teams.teamCreateFlow.noSeason") },
              ...d.seasons
                .filter((s) => s.season.status === "active" || s.season.status === "upcoming")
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
          if (!v.branchScopeId) e.branchScopeId = t("console.teams.teamCreateFlow.chooseBranch");
          if (!v.capacity || v.capacity < 1 || v.capacity > 200)
            e.capacity = t("console.teams.teamCreateFlow.capacityRange");
          return e;
        },
      },
    ],
  });

export function TeamCreateRoute() {
  const t = useT();
  const flow = useMemo(() => teamFlow(t), [t]);
  const sports = useTenantContext().data?.tenant.sports;
  const seasons = useAdminSeasons();
  const staff = useAdminStaff();
  const save = useSaveTeam();
  const data: TeamFlowData | undefined =
    sports && seasons.data && staff.data
      ? {
          sports: sports.filter((s) => s.enabled).map((s) => s.sportKey),
          seasons: seasons.data.seasons,
          staff: staff.data,
        }
      : undefined;
  return (
    <CreateFlow
      data={data}
      flow={flow}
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
