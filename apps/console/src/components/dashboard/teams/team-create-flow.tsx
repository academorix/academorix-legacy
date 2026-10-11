import type { AdminSeasonList, AdminStaffRow } from "@academorix/api";
import {
  useAdminSeasons,
  useAdminStaff,
  useSaveTeam,
  useTenantContext,
} from "@academorix/api/react";
import { sport, type Id, type SportKey, type TeamLevel } from "@academorix/domain";
import { notify } from "@/components/platform/notify";

import { CreateFlow, defineCreateFlow } from "../flows";
import { LEVEL_LABEL } from "../labels";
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

const LEVELS = Object.keys(LEVEL_LABEL) as TeamLevel[];
const asLevel = (v: string): TeamLevel => LEVELS.find((l) => l === v) ?? "development";

const teamFlow = defineCreateFlow<TeamValues, TeamFlowData>({
  id: "m3.team",
  // Access: `structure.edit` (the `branches` policy) — `teams` has no write policy in
  // @academorix/iam yet; the server checks `teams.create` on the branch either way.
  resource: "branches",
  tier: "drawer",
  module: "M3",
  title: "New team",
  description: "A squad or class in a branch, for a season.",
  submitLabel: "Create team",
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
      title: "Details",
      fields: (d) => [
        { name: "name", label: "Team name", kind: "text", required: true, placeholder: "U10 Boys" },
        {
          name: "sportKey",
          label: "Sport",
          kind: "select",
          required: true,
          options: d.sports.map((k) => ({ id: k, label: sport(k).name })),
        },
        { name: "ageGroup", label: "Age group", kind: "text", required: true, placeholder: "U10" },
        {
          name: "level",
          help: fieldHelp("newTeam", "level"),
          label: "Level",
          kind: "select",
          required: true,
          options: LEVELS.map((l) => ({ id: l, label: LEVEL_LABEL[l] })),
        },
        { name: "capacity", label: "Capacity", kind: "number", min: 1, max: 200, required: true },
        { name: "branchScopeId", label: "Branch", kind: "scope", required: true, allow: isBranch },
        {
          name: "seasonId",
          help: fieldHelp("newTeam", "season"),
          label: "Season",
          kind: "select",
          options: [
            { id: "", label: "No season" },
            ...d.seasons
              .filter((s) => s.season.status === "active" || s.season.status === "upcoming")
              .map((s) => ({ id: s.season.id, label: s.season.name })),
          ],
        },
        {
          name: "headCoachStaffId",
          help: fieldHelp("newTeam", "headCoach"),
          label: "Head coach",
          kind: "select",
          options: [
            { id: "", label: "Assign later" },
            ...d.staff.map((r) => ({ id: r.staff.id, label: r.staff.displayName })),
          ],
        },
      ],
      validate: (v): Record<string, string> => {
        const e: Record<string, string> = {};
        if (!v.name.trim()) e.name = "Name the team.";
        if (!v.sportKey) e.sportKey = "Choose the sport.";
        if (!v.ageGroup.trim()) e.ageGroup = "Enter the age group.";
        if (!v.branchScopeId) e.branchScopeId = "Choose the branch.";
        if (!v.capacity || v.capacity < 1 || v.capacity > 200) e.capacity = "1 to 200 places.";
        return e;
      },
    },
  ],
});

export function TeamCreateRoute() {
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
      flow={teamFlow}
      onSubmit={async (v) => {
        const sportKey = data?.sports.find((k) => k === v.sportKey);
        if (!sportKey) throw new Error("Choose the sport.");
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
        notify.success("Team created", { description: team.name });
        return { to: "/teams" };
      }}
    />
  );
}
