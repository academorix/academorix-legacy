import { fromPublicId, withTenant } from "@academorix/db";
import { api, APIError } from "encore.dev/api";
import { safety, tenancy } from "~encore/clients";

import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { blockedAudit, blockedStaff } from "#lib/staff-clearance";
import { recordChanged } from "../../../../../live/src/infra/topics";
import { recordAudit } from "../../tenancy/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { loadAcademy, type Academy, type Idem } from "../../tenancy/actions/console.action";
import { getOrm } from "../../../database/orm";
import { gate } from "../../tenancy/actions/gate";

/*
 * `PUT /tenancy/teams/bulk-edit` (backlog T19) — change ONE field on many teams from the Teams
 * list: head coach, age group, level or capacity. The rule per team is the single edit's:
 * `structure.edit` on the team's scope (the internal `saveTeam` checks it again). Everything is
 * checked before the first write, then each team is saved through `saveTeam` (so the
 * team-changed snapshot goes out once per team) and the answer reports every id:
 *   updated · unchanged (already that value) · not_found (unknown, another academy's, or not
 *   the caller's to edit — one answer, no existence leak) · refused (archived, coach not cleared).
 * One audit entry for the batch. A branch move is not offered: a team never changes branch
 * through an edit (its scope path would move under rosters, sessions and grants).
 */

const MAX_TEAMS = 200;
const LEVELS = ["foundation", "development", "advanced", "elite"] as const;

export type TeamBulkField = "headCoach" | "ageGroup" | "level" | "capacity";
export type TeamBulkOutcome = "updated" | "unchanged" | "not_found" | "refused";

export interface BulkEditTeamsRequest extends Idem {
  teamIds: string[];
  /** The one field to change; only its value below is read. */
  field: TeamBulkField;
  /** `headCoach`: the staff member who becomes head coach (the previous head stays as assistant). */
  headCoachStaffId?: string;
  ageGroup?: string;
  level?: string;
  capacity?: number;
}

export interface TeamBulkEditResult {
  teamId: string;
  outcome: TeamBulkOutcome;
  /** Why a team was refused (coach-safe text); null otherwise. */
  reason: string | null;
}

export interface BulkEditTeamsResponse {
  results: TeamBulkEditResult[];
  updated: number;
}

type Team = Academy["teams"][number];
type Input = Team["input"];

/** The value the request sets, checked; a bad value refuses the whole request. */
function readValue(req: BulkEditTeamsRequest): string | number {
  switch (req.field) {
    case "headCoach": {
      if (!req.headCoachStaffId)
        throw coded.invalidArgument("tenancy_choose_coach", "choose a coach");
      fromPublicId("staff", req.headCoachStaffId);
      return req.headCoachStaffId;
    }
    case "ageGroup": {
      const v = (req.ageGroup ?? "").trim();
      if (!v)
        throw coded.invalidArgument("tenancy_team_needs_age_group", "a team needs an age group");
      if (v.length > 40)
        throw coded.invalidArgument(
          "tenancy_age_group_is_at_most_40",
          "an age group is at most 40 characters",
        );
      return v;
    }
    case "level": {
      if (!(LEVELS as readonly string[]).includes(req.level ?? ""))
        throw coded.invalidArgument(
          "tenancy_level_is_foundation_development_advanced",
          "level is foundation, development, advanced or elite",
        );
      return req.level!;
    }
    case "capacity": {
      const v = req.capacity;
      if (v === undefined || !Number.isInteger(v) || v < 0)
        throw coded.invalidArgument(
          "tenancy_capacity_must_be_whole_number",
          "capacity must be a whole number",
        );
      return v;
    }
    default:
      throw coded.invalidArgument(
        "tenancy_field_is_headcoach_agegroup_level",
        "field is headCoach, ageGroup, level or capacity",
      );
  }
}

/** The team's input with the field set; null when it already has that value. */
export function applyTeamField(input: Input, field: TeamBulkField, value: string | number) {
  switch (field) {
    case "headCoach": {
      const head = input.coaches.find((c) => c.role === "head_coach");
      if (head?.staffId === value) return null;
      const coaches: Input["coaches"] = [
        { staffId: value as string, role: "head_coach" },
        ...input.coaches
          .filter((c) => c.staffId !== value)
          .map((c) => (c.role === "head_coach" ? { ...c, role: "assistant" as const } : c)),
      ];
      return { ...input, coaches };
    }
    case "ageGroup":
      return input.ageGroup === value ? null : { ...input, ageGroup: value as string };
    case "level":
      return input.level === value ? null : { ...input, level: value as string };
    case "capacity":
      return input.capacity === value ? null : { ...input, capacity: value as number };
  }
}

/** The deepest path every team sits under (the audit's scope). */
const commonPath = (paths: readonly string[]): string => {
  const parts = paths.map((p) => p.split("."));
  const out: string[] = [];
  for (let i = 0; parts.every((p) => i < p.length && p[i] === parts[0]![i]); i++)
    out.push(parts[0]![i]!);
  return out.join(".");
};

export const bulkEditTeams = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/tenancy/teams/bulk-edit" },
  async (req: BulkEditTeamsRequest): Promise<BulkEditTeamsResponse> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("teams", a.tenantID);
      if (!req.teamIds.length)
        throw coded.invalidArgument("tenancy_choose_at_least_one_team", "choose at least one team");
      if (req.teamIds.length > MAX_TEAMS)
        throw coded.invalidArgument(
          "tenancy_at_most_teams_at_time",
          `at most ${MAX_TEAMS} teams at a time`,
        );
      for (const id of req.teamIds) fromPublicId("team", id);
      const value = readValue(req);
      // Authorise before the helper (C-37): a replay never runs the callback.
      const orm = await getOrm();
      const x = await withTenant(orm, a, (em) => loadAcademy(em, a.tenantID));
      if (
        req.field === "headCoach" &&
        !x.staff.some((s) => s.staffId === value && s.status === "active")
      )
        throw coded.invalidArgument(
          "tenancy_that_coach_is_not_on_staff",
          "that coach isn't on the staff list",
        );

      const results = new Map<string, TeamBulkEditResult>();
      const plan: { team: Team; next: Input }[] = [];
      for (const id of new Set(req.teamIds)) {
        const team = x.teams.find((t) => t.id === id);
        if (!team || !can(a, "structure.edit", team.scopePath)) {
          results.set(id, { teamId: id, outcome: "not_found", reason: null });
          continue;
        }
        if (team.status === "archived") {
          results.set(id, { teamId: id, outcome: "refused", reason: "the team is archived" });
          continue;
        }
        const next = applyTeamField(team.input, req.field, value);
        if (!next) results.set(id, { teamId: id, outcome: "unchanged", reason: null });
        else plan.push({ team, next });
      }
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "bulkEditTeams",
          key: req.idempotencyKey,
        },
        async () => {
          // The vetting gate (§14.6) for a coach newly put on a team, asked once.
          let todo = plan;
          if (req.field === "headCoach") {
            const fresh = plan.filter((p) => !p.team.coaches.some((c) => c.staffId === value));
            const blocked = fresh.length
              ? await blockedStaff([value as string], (r) => safety.staffClearance(r))
              : [];
            if (blocked.length) {
              await recordAudit(
                a,
                a.tenantID,
                blockedAudit(commonPath(fresh.map((p) => p.team.scopePath)), "team", blocked),
              );
              for (const p of fresh)
                results.set(p.team.id, {
                  teamId: p.team.id,
                  outcome: "refused",
                  reason: blocked[0]!.reason,
                });
              todo = plan.filter((p) => !fresh.includes(p));
            }
          }

          const updated: Team[] = [];
          for (const { team, next } of todo) {
            try {
              await tenancy.saveTeam(next as never);
              updated.push(team);
              results.set(team.id, { teamId: team.id, outcome: "updated", reason: null });
              await announce(
                recordChanged.publish(
                  recordChange(a.tenantID, team.scopePath, "team", team.id, "update"),
                ),
              );
            } catch (e) {
              results.set(team.id, {
                teamId: team.id,
                outcome: "refused",
                reason: e instanceof APIError ? e.message : "the team couldn't be saved",
              });
            }
          }

          if (updated.length)
            await recordAudit(a, a.tenantID, {
              action: "team.updated",
              scopePath: commonPath(updated.map((t) => t.scopePath)),
              target: { type: "team", id: updated[0]!.id, label: `${updated.length} teams` },
              changes: [
                { field: "teams", after: updated.length, class: "public" },
                { field: "teamIds", after: updated.map((t) => t.id).join(","), class: "internal" },
                {
                  field: req.field,
                  after: value,
                  class: req.field === "headCoach" ? "internal" : "public",
                },
              ],
              idempotencyKey: req.idempotencyKey,
            });

          return {
            results: [...new Set(req.teamIds)].map((id) => results.get(id)!),
            updated: updated.length,
          };
        },
      );
    }),
);
