import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";

import { requirePermission, tenantCaller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { ScopeRow } from "../../../database/entities/entities";
import {
  ageRuleChanged,
  seasonChanged,
  staffChanged,
  teamChanged,
  windowChanged,
  type AgeRuleV1,
  type RegistrationWindowV1,
  type SeasonRefV1,
  type StaffChangedV1,
  type TeamCoachV1,
  type TeamSnapshotV1,
} from "../../../infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * Structure: a team IS a `team` scope node, so tenancy keeps its profile, the seasons and the
 * staff directory, and publishes full snapshots:
 *
 *   team-changed      people (team_refs), scheduling (teams + level), development,
 *                     competition, reports, safety (athlete team names);
 *   season-changed    people / development (season name + status);
 *   age-rule-changed  people (eligibility);
 *   window-changed    people (registration windows);
 *   staff-changed     safety (staff + office), calendar-sync (user ↔ staff), scheduling
 *                     (staff person links), reports (names + e-mail).
 *
 * Endpoints are internal (the dev seed and, later, the console structure screens call them);
 * `structure.edit` on the team's node / the root. Every write bumps a per-row revision the
 * events carry, so a subscriber can drop an out-of-order redelivery.
 */

interface TeamInput {
  teamId: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
  capacity: number;
  status: "active" | "archived";
  seasonId: string | null;
  ageRule: AgeRuleV1 | null;
  registrationWindow: RegistrationWindowV1 | null;
  plan: TeamSnapshotV1["plan"];
  coaches: { staffId: string; role: TeamCoachV1["role"] }[];
}

interface StaffProfile {
  staffId: string;
  userId: string | null;
  name: string;
  title: string;
  email: string | null;
  office: boolean;
  status: "active" | "left";
}

const TENANT = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

async function seasons(em: EntityManager, tenantUuid: string): Promise<Map<string, SeasonRefV1>> {
  const rows = await em.execute<{ profile: SeasonRefV1 }[]>(
    `SELECT profile FROM structure_seasons WHERE tenant_id = ?::uuid`,
    [tenantUuid],
  );
  return new Map(rows.map((r) => [r.profile.id, r.profile]));
}

async function staffDirectory(
  em: EntityManager,
  tenantUuid: string,
): Promise<Map<string, { p: StaffProfile; revision: number }>> {
  const rows = await em.execute<{ profile: StaffProfile; revision: number }[]>(
    `SELECT profile, revision FROM structure_staff WHERE tenant_id = ?::uuid`,
    [tenantUuid],
  );
  return new Map(rows.map((r) => [r.profile.staffId, { p: r.profile, revision: r.revision }]));
}

async function teamInputs(
  em: EntityManager,
  tenantUuid: string,
): Promise<{ input: TeamInput; revision: number }[]> {
  return em.execute<{ input: TeamInput; revision: number }[]>(
    `SELECT input, revision FROM structure_teams WHERE tenant_id = ?::uuid`,
    [tenantUuid],
  );
}

async function snapshot(
  em: EntityManager,
  input: TeamInput,
  tenantUuid: string,
): Promise<TeamSnapshotV1> {
  const scopeId = toPublicId("scope", fromPublicId("team", input.teamId));
  const node = await em.findOne(ScopeRow, { id: scopeId as never });
  if (!node || node.type !== "team")
    throw coded.invalidArgument(
      "tenancy_that_scope_node_is_not_team",
      "that scope node isn't a team",
    );
  // The branch is the nearest `branch` ancestor (by path prefix).
  const ancestors = node.path.split(".").map((_, i, all) => all.slice(0, i + 1).join("."));
  const up = await em.find(ScopeRow, { path: { $in: ancestors } as never, type: "branch" });
  const branch = up.sort((a, b) => b.path.length - a.path.length)[0] ?? null;
  const s = input.seasonId ? ((await seasons(em, tenantUuid)).get(input.seasonId) ?? null) : null;
  const dir = await staffDirectory(em, tenantUuid);
  return {
    teamId: input.teamId,
    scopeId,
    scopePath: node.path,
    branch: branch ? { scopeId: branch.id, path: branch.path, name: branch.name } : null,
    name: input.name,
    sportKey: input.sportKey,
    ageGroup: input.ageGroup,
    level: input.level,
    capacity: input.capacity,
    status: node.status === "archived" ? "archived" : input.status,
    season: s,
    ageRule: input.ageRule,
    registrationWindow: input.registrationWindow,
    plan: input.plan,
    coaches: input.coaches.map((c) => {
      const p = dir.get(c.staffId)?.p;
      return {
        staffId: c.staffId,
        userId: p?.userId ?? null,
        name: p?.name ?? "",
        title: p?.title ?? "",
        role: c.role,
      };
    }),
  };
}

async function publishTeam(
  tenantId: string,
  team: TeamSnapshotV1,
  revision: number,
  kind: "created" | "updated" | "archived",
) {
  await teamChanged.publish({
    version: 1,
    dedupeKey: `team:${team.teamId}:${revision}`,
    tenantId,
    kind,
    revision,
    team,
    occurredAt: new Date().toISOString(),
  });
}

export async function publishStaff(tenantId: string, em: EntityManager, staffId: string) {
  const tenantUuid = fromPublicId("tenant", tenantId);
  const s = (await staffDirectory(em, tenantUuid)).get(staffId);
  if (!s) return;
  const teamIds = (await teamInputs(em, tenantUuid))
    .filter(
      (t) => t.input.status === "active" && t.input.coaches.some((c) => c.staffId === staffId),
    )
    .map((t) => t.input.teamId);
  const msg: StaffChangedV1 = {
    version: 1,
    dedupeKey: `staff:${staffId}:${s.revision}:${teamIds.join(",")}`,
    tenantId,
    kind: s.p.status === "left" ? "left" : "saved",
    revision: s.revision,
    staff: { ...s.p, teamIds },
    occurredAt: new Date().toISOString(),
  };
  await staffChanged.publish(msg);
}

function validateTeam(t: TeamInput) {
  fromPublicId("team", t.teamId);
  if (t.seasonId) fromPublicId("season", t.seasonId);
  if (!t.name.trim()) throw coded.invalidArgument("tenancy_team_needs_name", "a team needs a name");
  if (!Number.isInteger(t.capacity) || t.capacity < 0)
    throw coded.invalidArgument(
      "tenancy_capacity_must_be_whole_number",
      "capacity must be a whole number",
    );
  for (const c of t.coaches) fromPublicId("staff", c.staffId);
  if (
    t.ageRule &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(t.ageRule.cutoff) || t.ageRule.maxAge < (t.ageRule.minAge ?? 0))
  )
    throw coded.invalidArgument(
      "tenancy_age_rule_needs_cutoff_date",
      "the age rule needs a cutoff date and maxAge ≥ minAge",
    );
}

async function writeTeam(
  em: EntityManager,
  input: TeamInput,
  tenantUuid: string,
): Promise<{ revision: number; created: boolean }> {
  const rows = await em.execute<{ revision: number; created: boolean }[]>(
    `INSERT INTO structure_teams (tenant_id, team_id, input, revision, updated_at)
     VALUES (?::uuid, ?, ?::jsonb, 1, now())
     ON CONFLICT (tenant_id, team_id) DO UPDATE
       SET input = EXCLUDED.input, revision = structure_teams.revision + 1, updated_at = now()
     RETURNING revision, (xmax = 0) AS created`,
    [tenantUuid, fromPublicId("team", input.teamId), JSON.stringify(input)],
  );
  return rows[0]!;
}

async function readTeam(em: EntityManager, teamId: string, tenantUuid: string): Promise<TeamInput> {
  const rows = await em.execute<{ input: TeamInput }[]>(
    `SELECT input FROM structure_teams WHERE tenant_id = ?::uuid AND team_id = ?`,
    [tenantUuid, fromPublicId("team", teamId)],
  );
  if (!rows[0]) throw coded.notFound("tenancy_team_not_found", "team not found");
  return rows[0].input;
}

/** Create or replace a team's profile (the node must already exist as a `team`). */
export const saveTeam = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/structure/teams" },
  async (req: TeamInput): Promise<TeamSnapshotV1> =>
    guard(async () => {
      const a = tenantCaller();
      validateTeam(req);
      const orm = await getOrm();
      const out = await withTenant(orm, a, async (em) => {
        const snap = await snapshot(em, req, fromPublicId("tenant", a.tenantID));
        requirePermission(a, "structure.edit", snap.scopePath);
        let before: TeamInput | null = null;
        try {
          before = await readTeam(em, req.teamId, fromPublicId("tenant", a.tenantID));
        } catch {
          before = null;
        }
        const w = await writeTeam(em, req, fromPublicId("tenant", a.tenantID));
        const touched = new Set([...(before?.coaches ?? []), ...req.coaches].map((c) => c.staffId));
        return { snap, w, touched: [...touched] };
      });
      await publishTeam(
        a.tenantID,
        out.snap,
        out.w.revision,
        out.snap.status === "archived" ? "archived" : out.w.created ? "created" : "updated",
      );
      await withTenant(orm, a, async (em) => {
        for (const s of out.touched) await publishStaff(a.tenantID, em, s);
      });
      return out.snap;
    }),
);

/** A team whose coach list a completed staff transfer changed, to publish after the commit. */
export interface RepointedTeam {
  snap: TeamSnapshotV1;
  revision: number;
}

/**
 * ACA-448 (row 2.13, G.1): a completed staff transfer takes the staff member off the coach lists
 * of the active teams under the branch they left, inside the transfer's own transaction (`em`).
 * Returns the snapshots to publish once it commits (`publishRepointedTeams`); iam's team-coach
 * sync then revokes their grants on those teams. Teams in other branches keep them.
 */
export async function dropCoachUnderBranch(
  em: EntityManager,
  tenantId: string,
  staffId: string,
  branchPath: string,
): Promise<RepointedTeam[]> {
  const tenantUuid = fromPublicId("tenant", tenantId);
  const out: RepointedTeam[] = [];
  for (const { input } of await teamInputs(em, tenantUuid)) {
    if (input.status !== "active" || !input.coaches.some((c) => c.staffId === staffId)) continue;
    let before: TeamSnapshotV1;
    try {
      before = await snapshot(em, input, tenantUuid);
    } catch {
      continue; // a team whose node is gone: nothing to re-point
    }
    if (!before.scopePath.startsWith(`${branchPath}.`)) continue;
    const next: TeamInput = {
      ...input,
      coaches: input.coaches.filter((c) => c.staffId !== staffId),
    };
    const w = await writeTeam(em, next, tenantUuid);
    out.push({
      snap: { ...before, coaches: before.coaches.filter((c) => c.staffId !== staffId) },
      revision: w.revision,
    });
  }
  return out;
}

/** After the transfer commits: each changed team's snapshot, then the staff member's teams. */
export async function publishRepointedTeams(
  tenantId: string,
  staffId: string,
  teams: readonly RepointedTeam[],
): Promise<void> {
  for (const t of teams) await publishTeam(tenantId, t.snap, t.revision, "updated");
  if (teams.length)
    await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      publishStaff(tenantId, em, staffId),
    );
}

/** The staff member's login (public user id), or null without one. */
export async function staffUserId(
  em: EntityManager,
  tenantId: string,
  staffId: string,
): Promise<string | null> {
  return (
    (await staffDirectory(em, fromPublicId("tenant", tenantId))).get(staffId)?.p.userId ?? null
  );
}

/** Set or clear a team's age rule → `age-rule-changed` (+ the team snapshot). */
export const setTeamAgeRule = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/structure/age-rules" },
  async (req: { teamId: string; ageRule: AgeRuleV1 | null }): Promise<TeamSnapshotV1> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      const out = await withTenant(orm, a, async (em) => {
        const input = {
          ...(await readTeam(em, req.teamId, fromPublicId("tenant", a.tenantID))),
          ageRule: req.ageRule,
        };
        validateTeam(input);
        const snap = await snapshot(em, input, fromPublicId("tenant", a.tenantID));
        requirePermission(a, "structure.edit", snap.scopePath);
        return { snap, w: await writeTeam(em, input, fromPublicId("tenant", a.tenantID)) };
      });
      await ageRuleChanged.publish({
        version: 1,
        dedupeKey: `age-rule:${req.teamId}:${out.w.revision}`,
        tenantId: a.tenantID,
        teamId: req.teamId,
        revision: out.w.revision,
        ageRule: req.ageRule,
        occurredAt: new Date().toISOString(),
      });
      await publishTeam(a.tenantID, out.snap, out.w.revision, "updated");
      return out.snap;
    }),
);

/** Open, change or close (null) a team's registration window → `window-changed` (+ snapshot). */
export const setTeamWindow = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/structure/windows" },
  async (req: {
    teamId: string;
    registrationWindow: RegistrationWindowV1 | null;
  }): Promise<TeamSnapshotV1> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      const out = await withTenant(orm, a, async (em) => {
        const input = {
          ...(await readTeam(em, req.teamId, fromPublicId("tenant", a.tenantID))),
          registrationWindow: req.registrationWindow,
        };
        const snap = await snapshot(em, input, fromPublicId("tenant", a.tenantID));
        requirePermission(a, "structure.edit", snap.scopePath);
        return { snap, w: await writeTeam(em, input, fromPublicId("tenant", a.tenantID)) };
      });
      await windowChanged.publish({
        version: 1,
        dedupeKey: `window:${req.teamId}:${out.w.revision}`,
        tenantId: a.tenantID,
        teamId: req.teamId,
        revision: out.w.revision,
        registrationWindow: req.registrationWindow,
        occurredAt: new Date().toISOString(),
      });
      await publishTeam(a.tenantID, out.snap, out.w.revision, "updated");
      return out.snap;
    }),
);

/** Create or update a season → `season-changed` (+ a snapshot of every team in it). */
export const saveSeason = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/structure/seasons" },
  async (req: {
    id?: string | null;
    name: string;
    status: string;
    startsOn: string;
    endsOn: string;
  }): Promise<SeasonRefV1> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.edit", null);
      if (req.id) fromPublicId("season", req.id);
      if (!["upcoming", "active", "closed", "archived"].includes(req.status))
        throw coded.invalidArgument(
          "tenancy_status_is_upcoming_active_closed",
          "status is upcoming, active, closed or archived",
        );
      if (!(req.startsOn < req.endsOn))
        throw coded.invalidArgument(
          "tenancy_season_ends_after_it_starts",
          "a season ends after it starts",
        );
      const season: SeasonRefV1 = {
        id: req.id ?? newPublicId("season"),
        name: req.name.trim(),
        status: req.status,
        startsOn: req.startsOn,
        endsOn: req.endsOn,
      };
      const orm = await getOrm();
      const teams = await withTenant(orm, a, async (em) => {
        await em.execute(
          `INSERT INTO structure_seasons (tenant_id, season_id, profile, updated_at)
           VALUES (${TENANT}, ?, ?::jsonb, now())
           ON CONFLICT (tenant_id, season_id) DO UPDATE SET profile = EXCLUDED.profile, updated_at = now()`,
          [fromPublicId("season", season.id), JSON.stringify(season)],
        );
        const out = [];
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        for (const t of await teamInputs(em, tenantUuid))
          if (t.input.seasonId === season.id)
            out.push({
              snap: await snapshot(em, t.input, fromPublicId("tenant", a.tenantID)),
              revision: t.revision,
            });
        return out;
      });
      await seasonChanged.publish({
        version: 1,
        dedupeKey: `season:${season.id}:${Date.now()}`,
        tenantId: a.tenantID,
        season,
        teamIds: teams.map((t) => t.snap.teamId),
        occurredAt: new Date().toISOString(),
      });
      for (const t of teams) await publishTeam(a.tenantID, t.snap, t.revision, "updated");
      return season;
    }),
);

/** Create or update a staff member → `staff-changed` (+ snapshots of the teams they coach). */
export const saveStaff = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/structure/staff" },
  async (req: {
    staffId?: string | null;
    userId: string | null;
    name: string;
    title: string;
    email?: string | null;
    office?: boolean;
    status?: "active" | "left";
  }): Promise<{ staffId: string; revision: number }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.edit", null);
      if (req.staffId) fromPublicId("staff", req.staffId);
      if (req.userId) fromPublicId("user", req.userId);
      if (!req.name.trim())
        throw coded.invalidArgument("tenancy_staff_need_name", "staff need a name");
      const profile: StaffProfile = {
        staffId: req.staffId ?? newPublicId("staff"),
        userId: req.userId,
        name: req.name.trim(),
        title: req.title,
        email: req.email ?? null,
        office: req.office ?? false,
        status: req.status ?? "active",
      };
      const orm = await getOrm();
      const out = await withTenant(orm, a, async (em) => {
        const [row] = await em.execute<{ revision: number }[]>(
          `INSERT INTO structure_staff (tenant_id, staff_id, profile, revision, updated_at)
           VALUES (${TENANT}, ?, ?::jsonb, 1, now())
           ON CONFLICT (tenant_id, staff_id) DO UPDATE
             SET profile = EXCLUDED.profile, revision = structure_staff.revision + 1, updated_at = now()
           RETURNING revision`,
          [fromPublicId("staff", profile.staffId), JSON.stringify(profile)],
        );
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        const teams = [];
        for (const t of await teamInputs(em, tenantUuid))
          if (t.input.coaches.some((c) => c.staffId === profile.staffId))
            teams.push({
              snap: await snapshot(em, t.input, fromPublicId("tenant", a.tenantID)),
              revision: t.revision,
            });
        return { revision: row!.revision, teams };
      });
      for (const t of out.teams) await publishTeam(a.tenantID, t.snap, t.revision, "updated");
      return { staffId: profile.staffId, revision: out.revision };
    }),
);

/** Every team snapshot of the caller's tenant (backfill for a new subscriber, the dev seed). */
export const structureTeams = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/structure/teams/list" },
  async (): Promise<{ teams: TeamSnapshotV1[] }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const out = [];
        for (const t of await teamInputs(em, fromPublicId("tenant", a.tenantID)))
          out.push(await snapshot(em, t.input, fromPublicId("tenant", a.tenantID)));
        return { teams: out };
      });
    }),
);

/** The caller's staff record in the active academy (identity's `GET /identity/me`). */
export const myStaff = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/structure/my-staff" },
  async (): Promise<{ staffId: string | null }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.execute<{ staff_id: string }[]>(
          `SELECT staff_id::text AS staff_id FROM structure_staff
            WHERE tenant_id = ?::uuid AND profile->>'userId' = ? AND profile->>'status' = 'active' ORDER BY updated_at LIMIT 1`,
          [fromPublicId("tenant", a.tenantID), a.userID],
        );
        return { staffId: rows[0] ? toPublicId("staff", rows[0].staff_id) : null };
      });
    }),
);

/**
 * Archive a team's profile inside the caller's transaction (the console's archive): the node is
 * marked archived by the caller; this flips the stored input to `archived` and returns what to
 * publish once the transaction commits (`publishArchivedTeam`). Null when already archived.
 */
export async function archiveTeamProfile(
  em: EntityManager,
  teamId: string,
  tenantUuid: string,
): Promise<{ snap: TeamSnapshotV1; revision: number } | null> {
  const input = await readTeam(em, teamId, tenantUuid);
  if (input.status === "archived") return null;
  const next: TeamInput = { ...input, status: "archived" };
  const w = await writeTeam(em, next, tenantUuid);
  return { snap: await snapshot(em, next, tenantUuid), revision: w.revision };
}

export async function publishArchivedTeam(
  tenantId: string,
  out: { snap: TeamSnapshotV1; revision: number },
): Promise<void> {
  await publishTeam(tenantId, out.snap, out.revision, "archived");
}
