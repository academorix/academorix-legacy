// --- squads: roster management --------------------------------------------------------------

interface UpdateRosterRoleRequest {
  teamId: string;
  athleteId: string;
  newRole: "captain" | "vice_captain" | "trialist" | "member";
}

export const updateRosterRole = api(
  { method: "PATCH", path: "/squads/roster/:athleteId/role", expose: true },
  async (req: UpdateRosterRoleRequest): Promise<{ ok: true }> =>
    guard(async () => {
      const auth = tenantCaller();
      const teamId = parseId("team", req.teamId);
      const athleteId = parseId("athlete", req.athleteId);
      return withScope(teamId, async (em) => {
        await requirePermission(auth, "rosters.manage", teamId);
        const member = await em.findOneOrFail(RosterRow, {
          teamId: teamId as never,
          athleteId: athleteId as never,
        });
        const oldRole = member.role;
        member.role = req.newRole;
        member.updatedAt = new Date();
        await em.flush();
        await recordAudit(em, auth, "roster.role_changed", {
          teamId,
          athleteId,
          before: oldRole,
          after: req.newRole,
        });
        return { ok: true };
      });
    }),
);

interface GetTeamRosterRequest {
  teamId: string;
}

export const getTeamRoster = api(
  { method: "GET", path: "/squads/teams/:teamId/roster", expose: true },
  async (req: GetTeamRosterRequest): Promise<{ members: any[] }> =>
    guard(async () => {
      const auth = tenantCaller();
      const teamId = parseId("team", req.teamId);
      return withScope(teamId, async (em) => {
        await requirePermission(auth, "teams.view", teamId);
        const roster = await em.find(
          RosterRow,
          { teamId: teamId as never },
          { orderBy: { lastName: "asc" } },
        );
        return {
          members: roster.map((r) => ({
            athleteId: r.athleteId as Id<"athlete">,
            firstName: r.firstName,
            lastName: r.lastName,
            role: r.role as "captain" | "vice_captain" | "trialist" | "member",
            position: r.position,
            jerseyNumber: r.jerseyNumber,
            eligibility: r.eligibility,
          })),
        };
      });
    }),
);
