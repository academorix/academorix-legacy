/**
 * The fixture adapter's staff + team setup module (contract: `../staff.ts`): create / edit a
 * team, and staff invites (invite → accept → the role and a staff record). Mirrors the backend
 * (services/tenancy/console.ts `upsertTeam`, services/iam/invites.ts): owners / admins invite
 * coaches and front desk; an open invite expires after 7 days. The fixture has no plan limits.
 */
import { scopeLabel, type Id, type Team, type User } from "@academorix/domain";

import { ApiError } from "../errors";
import type { StaffApi, StaffInviteView } from "../staff";
import { pageAccess, type PageModuleContext } from "./page-access";

type Methods = Pick<StaffApi, keyof StaffApi>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function staffModule(ctx: PageModuleContext): { methods: Methods } {
  const { world, currentUser, run, idempotent, recordAudit, now } = ctx;
  const access = pageAccess(world);
  const invites: (StaffInviteView & { token: string })[] = [];
  const view = ({ token: _t, ...i }: (typeof invites)[number]): StaffInviteView => ({
    ...i,
    status:
      i.status === "pending" && Date.parse(i.expiresAt) < now().getTime() ? "expired" : i.status,
  });
  const requireInviter = (u: User) => access.need(u, "iam.grants.manage", "invite staff");

  const methods: Methods = {
    saveTeam: (input) => {
      const u = currentUser();
      return idempotent("saveTeam", input.idempotencyKey, () => {
        access.need(u, "teams.create", "create teams");
        const branch = world.branches.find((b) => b.scopeId === input.branchScopeId);
        if (!branch) throw new ApiError("not_found", "Branch not found");
        if (input.seasonId && !world.seasons.some((s) => s.id === input.seasonId))
          throw new ApiError("not_found", "Season not found");
        if (!input.name.trim()) throw new ApiError("invalid_argument", "A team needs a name");
        if (input.coaches.filter((c) => c.role === "head_coach").length > 1)
          throw new ApiError("invalid_argument", "one head coach per team");
        let team = input.teamId ? world.teams.find((t) => t.id === input.teamId) : undefined;
        if (input.teamId && !team) throw new ApiError("not_found", "Team not found");
        const draft = {
          branchScopeId: branch.scopeId,
          seasonId: (input.seasonId ?? "") as Id<"season">,
          name: input.name.trim(),
          sportKey: input.sportKey,
          ageGroup: input.ageGroup.trim(),
          level: input.level,
          capacity: input.capacity,
          status: input.status ?? "active",
        };
        if (team) Object.assign(team, draft);
        else {
          const parent = world.scopes.find((s) => s.id === branch.scopeId)!;
          let label = scopeLabel(draft.name);
          while (world.scopes.some((s) => s.path === `${parent.path}.${label}`)) label += "_x";
          const id = `tea_${label}_${world.teams.length + 1}` as Id<"team">;
          team = {
            id,
            scopeId: `scp_${id}` as Id<"scope">,
            scopePath: `${parent.path}.${label}`,
            ...draft,
          } as Team;
          world.teams.push(team);
          world.scopes.push({
            id: team.scopeId,
            type: "team",
            name: team.name,
            path: team.scopePath,
            parentId: parent.id,
          });
        }
        const today = now().toISOString().slice(0, 10);
        for (const a of world.assignments)
          if (
            a.teamId === team.id &&
            a.endedOn === null &&
            !input.coaches.some((c) => c.staffId === a.staffId)
          )
            a.endedOn = today;
        for (const c of input.coaches) {
          const cur = world.assignments.find(
            (a) => a.teamId === team!.id && a.staffId === c.staffId && a.endedOn === null,
          );
          if (cur) cur.role = c.role;
          else
            world.assignments.push({
              staffId: c.staffId,
              teamId: team.id,
              role: c.role,
              startedOn: today,
              endedOn: null,
            });
        }
        recordAudit({
          action: input.teamId ? "team.updated" : "team.created",
          target: { type: "team", id: team.id, label: team.name },
          after: team,
          idempotencyKey: input.idempotencyKey,
        });
        return team;
      });
    },

    staffInvites: () =>
      run(() => {
        const u = currentUser();
        access.need(u, "iam.grants.view", "see staff access");
        return {
          invites: invites.slice().reverse().map(view),
          staffLogins: {
            used: world.staff.length,
            pending: invites.filter((i) => view(i).status === "pending").length,
          },
          canInvite: access.can(u, "iam.grants.manage"),
        };
      }),

    createStaffInvite: (input) => {
      const u = currentUser();
      return idempotent("createStaffInvite", input.idempotencyKey, () => {
        requireInviter(u);
        const email = input.email.trim().toLowerCase();
        if (!EMAIL.test(email))
          throw new ApiError("invalid_argument", "Enter a valid email address");
        if (input.name.trim().length < 2) throw new ApiError("invalid_argument", "Add their name");
        const teamIds = [...new Set(input.teamIds ?? [])];
        if (input.role !== "front_desk" && teamIds.length === 0)
          throw new ApiError("invalid_argument", "Choose the teams they coach");
        const scopeIds =
          input.role === "front_desk"
            ? [world.scopes.find((s) => s.parentId === null)!.id]
            : teamIds.map((t) => access.teamOr404(t).scopeId);
        if (invites.some((i) => i.email === email && view(i).status === "pending"))
          throw new ApiError(
            "failed_precondition",
            "There is already an open invite for that email",
          );
        const at = now();
        const inv = {
          id: `sti_${invites.length + 1}` as Id<"staffInvite">,
          email,
          name: input.name.trim(),
          role: input.role,
          scopeIds,
          status: "pending" as const,
          invitedByName: access.userName(u.id),
          createdAt: at.toISOString(),
          expiresAt: new Date(at.getTime() + 7 * 86_400_000).toISOString(),
          acceptedAt: null,
          token: `fixture.${invites.length + 1}.${Math.random().toString(36).slice(2)}`,
        };
        invites.push(inv);
        recordAudit({
          action: "staff_invite.created",
          target: { type: "staff_invite", id: inv.id, label: inv.role },
          after: { role: inv.role },
          idempotencyKey: input.idempotencyKey,
        });
        return view(inv);
      });
    },

    revokeStaffInvite: (input) => {
      const u = currentUser();
      return idempotent("revokeStaffInvite", input.idempotencyKey, () => {
        requireInviter(u);
        const inv = invites.find((i) => i.id === input.inviteId);
        if (!inv) throw new ApiError("not_found", "Invite not found");
        if (view(inv).status !== "pending")
          throw new ApiError("failed_precondition", "Only a pending invite can be revoked");
        inv.status = "revoked" as never;
        return view(inv);
      });
    },

    acceptStaffInvite: (input) => {
      const u = currentUser();
      return idempotent("acceptStaffInvite", input.idempotencyKey, () => {
        const inv = invites.find((i) => i.token === input.token);
        if (!inv || view(inv).status !== "pending" || inv.email !== u.email.toLowerCase())
          throw new ApiError("not_found", "Invite not found");
        inv.status = "accepted" as never;
        inv.acceptedAt = now().toISOString() as never;
        return { tenantId: world.tenant.id, role: inv.role };
      });
    },
  };
  return { methods };
}
