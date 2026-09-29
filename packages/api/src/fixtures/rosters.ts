/**
 * The fixture adapter's Rosters module (Teams › Rosters).
 *
 * One read per season across the caller's teams (a coach: only his). Eligibility is the
 * medical clearance *status* (never details). Adding / removing go through the M2 contract
 * (`enrollAthlete` / `endEnrollment` — placement and age rules stay there); shirt number,
 * position and squad role are edited here, numbers unique per team. Every write is audited.
 */
import { ageOn, sport, type Enrollment, type Id, type Team, type User } from "@academorix/domain";

import { ApiError } from "../errors";
import { rosterEligibility, type RosterBoard, type RostersApi, type RosterTeam } from "../rosters";
import { auditSnapshot } from "./audit";
import { pageAccess, type PageModuleContext } from "./page-access";

type Methods = Pick<RostersApi, keyof RostersApi>;

export function rostersModule(ctx: PageModuleContext): { methods: Methods } {
  const { world, now, currentUser, run, idempotent, recordAudit } = ctx;
  const access = pageAccess(world);

  const positionsOf = (t: Team): readonly string[] =>
    sport(t.sportKey).attributeSet.attributes.find((a) => a.key === "position")?.options ?? [];

  const visibleTeam = (u: User, teamId: string): Team => {
    const scope = access.teamScope(u);
    const t = world.teams.find((x) => x.id === teamId);
    if (!t || (scope && !scope.has(t.id))) throw new ApiError("not_found", "Team not found");
    return t;
  };

  function teamView(t: Team): RosterTeam {
    const season = world.seasons.find((s) => s.id === t.seasonId);
    const players = world.enrollments
      .filter((e) => e.teamId === t.id && e.endedOn === null)
      .map((e) => {
        const a = world.athletes.find((x) => x.id === e.athleteId)!;
        const pos = e.attributes?.position;
        return {
          enrollmentId: e.id,
          athleteId: a.id,
          name: `${a.firstName} ${a.lastName}`,
          age: ageOn(a.dateOfBirth, now()),
          jerseyNumber: e.jerseyNumber,
          position: typeof pos === "string" ? pos : null,
          squadRole: e.squadRole,
          eligibility: rosterEligibility(world.medicalClearance.get(a.id) ?? "unknown"),
          startedOn: e.startedOn,
        };
      })
      .sort(
        (a, b) => (a.jerseyNumber ?? 999) - (b.jerseyNumber ?? 999) || a.name.localeCompare(b.name),
      );
    const staff = world.assignments
      .filter((a) => a.teamId === t.id && a.endedOn === null)
      .map((a) => ({
        staffId: a.staffId,
        name: world.staff.find((s) => s.id === a.staffId)?.displayName ?? "Coach",
        role: a.role,
      }))
      .sort((a, b) => Number(b.role === "head_coach") - Number(a.role === "head_coach"));
    const free = t.capacity - players.length;
    const uncleared = players.filter((p) => p.eligibility !== "cleared").length;
    const alerts = [
      free < 0
        ? `Over capacity by ${-free}`
        : free <= 2
          ? `${free === 0 ? "Full" : `${free} ${free === 1 ? "place" : "places"} left`}`
          : null,
      uncleared ? `${uncleared} need${uncleared === 1 ? "s" : ""} clearance` : null,
    ].filter(Boolean);
    return {
      teamId: t.id,
      name: t.name,
      sportKey: t.sportKey,
      ageGroup: t.ageGroup,
      level: t.level,
      branchName: access.branchName(t.branchScopeId),
      seasonId: t.seasonId,
      seasonName: season?.name ?? "",
      capacity: t.capacity,
      players,
      staff,
      positions: positionsOf(t),
      alert: alerts.length ? alerts.join(" · ") : null,
    };
  }

  const enrollmentOr404 = (u: User, id: string): Enrollment => {
    const e = world.enrollments.find((x) => x.id === id && x.endedOn === null);
    if (!e) throw new ApiError("not_found", "Roster entry not found");
    visibleTeam(u, e.teamId);
    return e;
  };
  const requireManage = (u: User) => access.need(u, "athletes.enroll", "change rosters");
  const scopePathOf = (teamId: string) => world.teams.find((t) => t.id === teamId)?.scopePath;

  function checkDetails(
    t: Team,
    selfId: string | null,
    d: { jerseyNumber?: number | null; position?: string | null },
  ) {
    if (d.jerseyNumber !== undefined && d.jerseyNumber !== null) {
      if (!Number.isInteger(d.jerseyNumber) || d.jerseyNumber < 0 || d.jerseyNumber > 99)
        throw new ApiError("invalid_argument", "Shirt numbers run from 0 to 99", [
          { field: "jerseyNumber", message: "0–99" },
        ]);
      const taken = world.enrollments.find(
        (e) =>
          e.teamId === t.id &&
          e.endedOn === null &&
          e.id !== selfId &&
          e.jerseyNumber === d.jerseyNumber,
      );
      if (taken)
        throw new ApiError("failed_precondition", `#${d.jerseyNumber} is already taken`, [
          { field: "jerseyNumber", message: `${access.athleteName(taken.athleteId)} wears it` },
        ]);
    }
    if (d.position && !positionsOf(t).includes(d.position))
      throw new ApiError("invalid_argument", "Unknown position for this sport", [
        { field: "position", message: `One of ${positionsOf(t).join(", ") || "—"}` },
      ]);
  }

  const methods: Methods = {
    adminRosters: (query) =>
      run(() => {
        const u = currentUser();
        const scope = access.teamScope(u);
        const seasons = world.seasons
          .filter((s) => world.teams.some((t) => t.seasonId === s.id))
          .map((s) => ({ id: s.id, name: s.name, status: s.status }));
        const seasonId =
          query?.seasonId ?? world.seasons.find((s) => s.status === "active")?.id ?? null;
        const teams = world.teams
          .filter(
            (t) =>
              t.status !== "archived" &&
              (!seasonId || t.seasonId === seasonId) &&
              (!scope || scope.has(t.id)),
          )
          .map(teamView)
          .sort((a, b) => a.name.localeCompare(b.name));
        const board: RosterBoard = {
          seasons,
          seasonId,
          teams,
          can: { manage: access.can(u, "athletes.enroll") && !access.isCoach(u) },
        };
        return board;
      }),

    async addToRoster(input) {
      const u = currentUser();
      requireManage(u);
      const t = visibleTeam(u, input.teamId);
      checkDetails(t, null, input);
      const en = await ctx.client().enrollAthlete({
        idempotencyKey: `roster:${input.idempotencyKey}`,
        athleteId: input.athleteId,
        teamId: input.teamId,
        squadRole: input.squadRole,
        jerseyNumber: input.jerseyNumber ?? null,
      });
      return idempotent("addToRoster", input.idempotencyKey, () => {
        const e = world.enrollments.find((x) => x.id === en.id)!;
        if (input.position) e.attributes = { ...e.attributes, position: input.position };
        recordAudit({
          action: "enrollment.created",
          target: {
            type: "enrollment",
            id: e.id,
            label: `${access.athleteName(e.athleteId)} · ${t.name}`,
            parent: { type: "athlete", id: e.athleteId },
          },
          after: e,
          idempotencyKey: input.idempotencyKey,
          scopePath: t.scopePath,
        });
        return teamView(t);
      });
    },

    async removeFromRoster(input) {
      const u = currentUser();
      requireManage(u);
      const e = enrollmentOr404(u, input.enrollmentId);
      const before = auditSnapshot(e);
      await ctx.client().endEnrollment({
        idempotencyKey: `roster-end:${input.idempotencyKey}`,
        enrollmentId: e.id,
        reason: input.reason,
      });
      return idempotent("removeFromRoster", input.idempotencyKey, () => {
        const t = access.teamOr404(e.teamId);
        recordAudit({
          action: "enrollment.ended",
          target: {
            type: "enrollment",
            id: e.id,
            label: `${access.athleteName(e.athleteId)} · ${t.name}`,
            parent: { type: "athlete", id: e.athleteId },
          },
          before,
          after: e,
          reason: input.note?.trim() || input.reason,
          idempotencyKey: input.idempotencyKey,
          scopePath: t.scopePath,
        });
        return teamView(t);
      });
    },

    updateRosterEntry: (input) =>
      idempotent("updateRosterEntry", input.idempotencyKey, () => {
        const u = currentUser();
        requireManage(u);
        const e = enrollmentOr404(u, input.enrollmentId);
        const t = access.teamOr404(e.teamId);
        checkDetails(t, e.id, input);
        const before = auditSnapshot(e);
        e.jerseyNumber = input.jerseyNumber;
        e.squadRole = input.squadRole;
        const attrs = { ...e.attributes };
        if (input.position) attrs.position = input.position;
        else delete attrs.position;
        e.attributes = attrs;
        recordAudit({
          action: "enrollment.updated",
          target: {
            type: "enrollment",
            id: e.id,
            label: `${access.athleteName(e.athleteId)} · ${t.name}`,
            parent: { type: "athlete", id: e.athleteId as Id<"athlete"> },
          },
          before,
          after: e,
          idempotencyKey: input.idempotencyKey,
          scopePath: scopePathOf(t.id),
        });
        return teamView(t);
      }),
  };
  return { methods };
}
