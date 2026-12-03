import { ageOn, sport, type SportKey } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { config, medical, people, tenancy } from "~encore/clients";

import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { admitSuspendedRegisterRead, SUSPENDED_REGISTER_READS_FLAG } from "#lib/read-only";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import type { Caller } from "../../athletes/services/access.service";
import { recordAudit } from "../../people/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  AthleteRow,
  EnrollmentRow,
  TeamRefRow,
  type TeamRef,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { athleteWire, enrollmentWire } from "../../athletes/services/views.service";
import type { AthleteWire, EnrollmentWire } from "../../people/functions/wire.function";
import { gate } from "../../people/functions/gate.function";

/*
 * Rosters (Teams › Rosters) and a team's roster for the team page (BE-2, 2026-09-30).
 *
 * One read per season across the caller's teams: staff with `teams.view` see every team,
 * a coach only the teams they coach (team read model). Players carry shirt number, position,
 * squad role and an eligibility word from medical's clearance STATUS (valid / expired /
 * unknown) — never a diagnosis or note. Staff names come from tenancy's team snapshots.
 * Adding and ending go through `enrollAthlete` / `endEnrollment` (placement, capacity and age
 * rules stay there); number / position / role are edited here, numbers unique per team.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

export interface RosterPlayerWire {
  enrollmentId: string;
  athleteId: string;
  name: string;
  age: number;
  jerseyNumber: number | null;
  position: string | null;
  squadRole: string;
  eligibility: string;
  startedOn: string;
}
export interface RosterTeamWire {
  teamId: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
  branchName: string;
  seasonId: string;
  seasonName: string;
  capacity: number;
  players: RosterPlayerWire[];
  staff: { staffId: string; name: string; role: string }[];
  positions: string[];
  alert: string | null;
}

const positionsOf = (sportKey: string): string[] => [
  ...(sport(sportKey as SportKey).attributeSet.attributes.find((a) => a.key === "position")
    ?.options ?? []),
];
const eligibilityOf = (c: string | undefined) =>
  c === "valid" ? "cleared" : c === "expired" ? "clearance_expired" : "clearance_unknown";

const reaches = (a: Caller, t: TeamRef) =>
  can(a, "teams.view", t.scopePath) ||
  t.coachUserIds.includes(a.userID) ||
  a.grants.some(
    (g) =>
      (g.role === "coach" || g.role === "head_coach") &&
      (t.scopePath === g.scopePath || t.scopePath.startsWith(`${g.scopePath}.`)),
  );

async function staffByTeam(): Promise<
  Map<string, { staffId: string; name: string; role: string }[]>
> {
  try {
    const r = await tenancy.structureTeams();
    return new Map(
      r.teams.map((t) => [
        t.teamId,
        t.coaches
          .map((c) => ({
            staffId: c.staffId,
            name: c.name || "Coach",
            role: c.role === "head_coach" ? "head_coach" : "assistant",
          }))
          .sort((x, y) => Number(y.role === "head_coach") - Number(x.role === "head_coach")),
      ]),
    );
  } catch {
    return new Map();
  }
}

async function clearances(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  try {
    const r = await medical.statusFor({ athleteIds: ids.slice(0, 500) });
    return new Map(r.athletes.map((x) => [x.athleteId, x.clearance]));
  } catch {
    return new Map();
  }
}

async function teamViews(a: Caller, teams: TeamRef[]): Promise<RosterTeamWire[]> {
  const orm = await getOrm();
  const { enrollments, athletes } = await withTenant(orm, a, async (em) => {
    const enrollmentsInner = teams.length
      ? await em.find(
          EnrollmentRow,
          { teamId: { $in: teams.map((t) => t.id) as never[] }, endedOn: null },
          { filters: { scope: false } },
        )
      : [];
    const athletesInner = enrollmentsInner.length
      ? await em.find(
          AthleteRow,
          {
            id: { $in: enrollmentsInner.map((e) => e.athleteId) as never[] },
            status: { $ne: "archived" },
          },
          { filters: { scope: false } },
        )
      : [];
    return { enrollments: enrollmentsInner, athletes: athletesInner };
  });
  const byId = new Map(athletes.map((x) => [x.id as string, x]));
  const [staff, clear] = await Promise.all([staffByTeam(), clearances([...byId.keys()])]);
  const now = new Date();
  return teams.map((t) => {
    const players = enrollments
      .filter((e) => e.teamId === t.id && byId.has(e.athleteId))
      .map((e) => {
        const x = byId.get(e.athleteId)!;
        const pos = e.attributes?.position;
        return {
          enrollmentId: e.id,
          athleteId: x.id,
          name: `${x.firstName} ${x.lastName}`,
          age: ageOn(x.dateOfBirth, now),
          jerseyNumber: e.jerseyNumber ?? null,
          position: typeof pos === "string" ? pos : null,
          squadRole: e.squadRole,
          eligibility: eligibilityOf(clear.get(x.id)),
          startedOn: String(e.startedOn).slice(0, 10),
        };
      })
      .sort(
        (p, q) => (p.jerseyNumber ?? 999) - (q.jerseyNumber ?? 999) || p.name.localeCompare(q.name),
      );
    const free = t.capacity - players.length;
    const uncleared = players.filter((p) => p.eligibility !== "cleared").length;
    const alerts = [
      free < 0
        ? `Over capacity by ${-free}`
        : free <= 2
          ? free === 0
            ? "Full"
            : `${free} ${free === 1 ? "place" : "places"} left`
          : null,
      uncleared ? `${uncleared} need${uncleared === 1 ? "s" : ""} clearance` : null,
    ].filter(Boolean);
    return {
      teamId: t.id,
      name: t.name,
      sportKey: t.sportKey,
      ageGroup: t.ageGroup,
      level: t.level,
      branchName: t.branchName,
      seasonId: t.seasonId,
      seasonName: t.seasonName,
      capacity: t.capacity,
      players,
      staff: staff.get(t.id) ?? [],
      positions: positionsOf(t.sportKey),
      alert: alerts.length ? alerts.join(" · ") : null,
    };
  });
}

async function visibleTeams(a: Caller): Promise<TeamRef[]> {
  const all = await withTenant(await getOrm(), a, (em) =>
    em.find(TeamRefRow, {}, { filters: { scope: false } }),
  );
  return all.filter((t) => reaches(a, t));
}

async function teamOr404(a: Caller, teamId: string): Promise<TeamRef> {
  fromPublicId("team", teamId);
  const t = (await visibleTeams(a)).find((x) => x.id === teamId);
  if (!t) throw coded.notFound("people_team_not_found", "team not found");
  return t;
}

const needEnroll = (a: Caller, t: TeamRef) => {
  if (!can(a, "athletes.enroll", t.scopePath))
    throw coded.permissionDenied(
      "people_missing_permission_athletes_enroll",
      "missing permission athletes.enroll",
    );
};

/** `GET /people/rosters?seasonId=` — the caller's teams (a coach: their own) with players and staff. */
export const adminRosters = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/rosters" },
  async (q: {
    seasonId?: Query<"seasonId">;
  }): Promise<{
    seasons: { id: string; name: string; status: string }[];
    seasonId: string | null;
    teams: RosterTeamWire[];
    can: { manage: boolean };
  }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("rosters", a.tenantID);
      if (q.seasonId) fromPublicId("season", q.seasonId);
      const teams = await visibleTeams(a);
      const seasons = [
        ...new Map(
          teams.map((t) => [
            t.seasonId,
            { id: t.seasonId, name: t.seasonName, status: t.seasonStatus },
          ]),
        ).values(),
      ];
      const seasonId =
        q.seasonId ?? seasons.find((s) => s.status === "active")?.id ?? seasons[0]?.id ?? null;
      const shown = teams
        .filter((t) => t.status !== "archived" && (!seasonId || t.seasonId === seasonId))
        .sort((x, y) => x.name.localeCompare(y.name));
      return {
        seasons,
        seasonId,
        teams: await teamViews(a, shown),
        can: { manage: can(a, "athletes.enroll", a.grantedPaths[0] ?? null) },
      };
    }),
);

function checkNumber(n: number | null | undefined) {
  if (n === undefined || n === null) return;
  if (!Number.isInteger(n) || n < 0 || n > 99)
    throw coded.invalidArgument(
      "people_shirt_numbers_run_from_0",
      "Shirt numbers run from 0 to 99",
    );
}

async function assertNumberFree(
  a: Caller,
  teamId: string,
  n: number | null | undefined,
  self: string | null,
) {
  if (n === undefined || n === null) return;
  const taken = await withTenant(await getOrm(), a, (em) =>
    em.findOne(
      EnrollmentRow,
      { teamId: teamId as never, endedOn: null, jerseyNumber: n },
      { filters: { scope: false } },
    ),
  );
  if (taken && taken.id !== self)
    throw coded.failedPrecondition("people_is_already_taken", `#${n} is already taken`);
}

async function applyDetails(
  a: Caller,
  enrollmentId: string,
  d: { jerseyNumber?: number | null; position?: string | null; squadRole?: string },
) {
  await withTenant(await getOrm(), a, async (em) => {
    const e = await em.findOneOrFail(
      EnrollmentRow,
      { id: enrollmentId as never },
      { filters: { scope: false } },
    );
    if (d.jerseyNumber !== undefined) e.jerseyNumber = d.jerseyNumber;
    if (d.squadRole) e.squadRole = d.squadRole;
    if (d.position !== undefined) {
      const attrs = { ...e.attributes };
      if (d.position) attrs.position = d.position;
      else delete attrs.position;
      e.attributes = attrs;
    }
    e.updatedAt = new Date();
    await em.flush();
  });
}

/** `POST /people/rosters/entries` — enrolls an athlete (M2 rules) and sets number / position / role. */
export const addToRoster = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/rosters/entries" },
  async (
    req: Idem & {
      teamId: string;
      athleteId: string;
      jerseyNumber?: number | null;
      position?: string | null;
      squadRole?: string;
    },
  ): Promise<RosterTeamWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("rosters", a.tenantID);
      const t = await teamOr404(a, req.teamId);
      needEnroll(a, t);
      checkNumber(req.jerseyNumber);
      if (req.position && !positionsOf(t.sportKey).includes(req.position))
        throw coded.invalidArgument(
          "people_unknown_position_for_this_sport",
          "Unknown position for this sport",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "addToRoster",
          key: req.idempotencyKey,
        },
        async () => {
          await assertNumberFree(a, t.id, req.jerseyNumber, null);
          const en = await people.enrollAthlete({
            idempotencyKey: `roster.${req.idempotencyKey}`.slice(0, 128),
            athleteId: req.athleteId,
            teamId: t.id,
            ...(req.squadRole ? { squadRole: req.squadRole } : {}),
            jerseyNumber: req.jerseyNumber ?? null,
          });
          if (req.position) await applyDetails(a, en.id, { position: req.position });
          return (await teamViews(a, [t]))[0]!;
        },
      );
    }),
);

async function entryTeam(a: Caller, enrollmentId: string) {
  fromPublicId("enrollment", enrollmentId);
  const e = await withTenant(await getOrm(), a, (em) =>
    em.findOne(
      EnrollmentRow,
      { id: enrollmentId as never, endedOn: null },
      { filters: { scope: false } },
    ),
  );
  if (!e) throw coded.notFound("people_roster_entry_not_found", "roster entry not found");
  return { e, t: await teamOr404(a, e.teamId) };
}

/** `PATCH /people/rosters/entries/:enrollmentId` — shirt number / position / squad role. */
export const updateRosterEntry = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/people/rosters/entries/:enrollmentId",
  },
  async (
    req: Idem & {
      enrollmentId: string;
      jerseyNumber: number | null;
      position: string | null;
      squadRole: string;
    },
  ): Promise<RosterTeamWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("rosters", a.tenantID);
      const { e, t } = await entryTeam(a, req.enrollmentId);
      needEnroll(a, t);
      checkNumber(req.jerseyNumber);
      if (!["player", "captain", "trialist"].includes(req.squadRole))
        throw coded.invalidArgument(
          "people_squad_role_is_player_captain",
          "squad role is player, captain or trialist",
        );
      if (req.position && !positionsOf(t.sportKey).includes(req.position))
        throw coded.invalidArgument(
          "people_unknown_position_for_this_sport",
          "Unknown position for this sport",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateRosterEntry",
          key: req.idempotencyKey,
        },
        async () => {
          await assertNumberFree(a, t.id, req.jerseyNumber, e.id);
          await applyDetails(a, e.id, req);
          await recordAudit(a, a.tenantID, {
            action: "enrollment.updated",
            scopePath: t.scopePath,
            target: { type: "enrollment", id: e.id, label: t.name, athleteId: e.athleteId },
            changes: [
              {
                field: "jerseyNumber",
                before: e.jerseyNumber ?? null,
                after: req.jerseyNumber,
                class: "public",
              },
              { field: "squadRole", before: e.squadRole, after: req.squadRole, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, e.scopePath, "enrollment", e.id, "update"),
            ),
          );
          return (await teamViews(a, [t]))[0]!;
        },
      );
    }),
);

/** `PUT /people/rosters/entries/:enrollmentId/end` — ends the enrollment (never deletes it). */
export const removeFromRoster = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/rosters/entries/:enrollmentId/end",
  },
  async (
    req: Idem & { enrollmentId: string; reason: string; note?: string | null },
  ): Promise<RosterTeamWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("rosters", a.tenantID);
      const { e, t } = await entryTeam(a, req.enrollmentId);
      needEnroll(a, t);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "removeFromRoster",
          key: req.idempotencyKey,
        },
        async () => {
          await people.endEnrollment({
            idempotencyKey: `roster.${req.idempotencyKey}`.slice(0, 128),
            enrollmentId: e.id,
            reason: req.reason,
          });
          return (await teamViews(a, [t]))[0]!;
        },
      );
    }),
);

/**
 * `GET /people/teams/:teamId/roster` — the team page's roster (athlete + enrollment + age). The
 * register's names too (ACA-3482): `safety-read`, so a suspended academy's coach still sees who
 * to mark, only behind `safety.suspendedRegisterReads` (lib/read-only.ts).
 */
export const teamRosterEntries = api(
  {
    expose: true,
    tags: ["safety-read"],
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/people/teams/:teamId/roster",
  },
  async ({
    teamId,
  }: {
    teamId: string;
  }): Promise<{
    entries: {
      athlete: AthleteWire;
      enrollment: EnrollmentWire;
      age: number;
      attendanceRate: number | null;
    }[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      await admitSuspendedRegisterRead(a.tenantStatus, () =>
        config.platformCapabilityFlag({ key: SUSPENDED_REGISTER_READS_FLAG }),
      );
      await gate.requireModule("rosters", a.tenantID);
      const t = await teamOr404(a, teamId);
      return withTenant(await getOrm(), a, async (em) => {
        const on = await em.find(
          EnrollmentRow,
          { teamId: t.id as never, endedOn: null },
          { filters: { scope: false } },
        );
        const athletes = on.length
          ? await em.find(
              AthleteRow,
              { id: { $in: on.map((e) => e.athleteId) as never[] }, status: { $ne: "archived" } },
              { filters: { scope: false } },
            )
          : [];
        const byId = new Map(athletes.map((x) => [x.id as string, x]));
        const now = new Date();
        return {
          entries: on.flatMap((e) => {
            const x = byId.get(e.athleteId);
            // A list never carries medical notes.
            return x
              ? [
                  {
                    athlete: { ...athleteWire(x), medicalNotes: null },
                    enrollment: enrollmentWire(e),
                    age: ageOn(x.dateOfBirth, now),
                    attendanceRate: null,
                  },
                ]
              : [];
          }),
        };
      });
    }),
);
