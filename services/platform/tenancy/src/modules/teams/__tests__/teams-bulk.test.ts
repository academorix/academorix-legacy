import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { clearStaff } from "../../../../../../care/safety/src/__tests__/testing";
import { applyTeamField } from "../actions/teams-bulk";

/*
 * Bulk "change one field" for teams (teams-bulk.ts, backlog T19): per-id outcomes, the same
 * answer for a team that isn't there, isn't yours or is another academy's (no leak), one
 * `structure.edit` check per team, the vetting gate for a new head coach, and idempotency.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "region", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const as = { authData: owner };
  const s = await tenancy.adminStructure(as);
  const branch = (name: string) =>
    tenancy.upsertBranch(
      {
        idempotencyKey: idem(),
        organizationScopeId: s.organizations[0]!.organization.scopeId,
        regionId: s.regions[0]!.id,
        name,
        address: "Al Wasl Rd",
        city: "Dubai",
        sports: ["football"],
        capacity: 100,
        facilities: [],
      },
      as,
    );
  const downtown = await branch("Downtown");
  const marina = await branch("Marina");
  const omar = await tenancy.saveStaff(
    { userId: null, name: "Omar Head", title: "Head coach", email: "omar@example.test" },
    as,
  );
  const nadia = await tenancy.saveStaff(
    { userId: null, name: "Nadia Coach", title: "Coach", email: "nadia@example.test" },
    as,
  );
  await clearStaff([omar.staffId, nadia.staffId], as);
  // Never cleared: the vetting gate refuses her on a new team.
  const uma = await tenancy.saveStaff(
    { userId: null, name: "Uma Uncleared", title: "Coach", email: "uma@example.test" },
    as,
  );
  const team = (branchScopeId: string, name: string) =>
    tenancy.upsertTeam(
      {
        idempotencyKey: idem(),
        branchScopeId,
        seasonId: null,
        name,
        sportKey: "football",
        ageGroup: "U10",
        level: "development",
        capacity: 16,
        coaches: [{ staffId: omar.staffId, role: "head_coach" }],
      },
      as,
    );
  const d1 = await team(downtown.scopeId, "U10 Owls");
  const d2 = await team(downtown.scopeId, "U10 Hawks");
  const m1 = await team(marina.scopeId, "U10 Kites");
  return { ...t, owner, downtown, marina, omar, nadia, uma, d1, d2, m1 };
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;

const teamsOf = async (who: AuthData) =>
  new Map((await tenancy.adminTeams({ authData: who })).teams.map((r) => [r.team.id, r] as const));

beforeAll(async () => {
  A = await academy("tbka");
  B = await academy("tbkb");
});

describe("bulkEditTeams", () => {
  it("changes one field on every team and reports each id; a replay gives the same answer", async () => {
    const key = idem();
    const req = {
      idempotencyKey: key,
      teamIds: [A.d1.id, A.d2.id, A.m1.id],
      field: "capacity" as const,
      capacity: 20,
    };
    const r = await tenancy.bulkEditTeams(req, { authData: A.owner });
    expect(r.updated).toBe(3);
    expect(r.results.map((x) => x.outcome)).toEqual(["updated", "updated", "updated"]);
    expect((await teamsOf(A.owner)).get(A.m1.id)!.team.capacity).toBe(20);
    expect(await tenancy.bulkEditTeams(req, { authData: A.owner })).toEqual(r);

    // Already that value: unchanged, nothing written.
    const again = await tenancy.bulkEditTeams(
      { ...req, idempotencyKey: idem() },
      { authData: A.owner },
    );
    expect(again.updated).toBe(0);
    expect(again.results.every((x) => x.outcome === "unchanged")).toBe(true);
  });

  it("sets level and age group and keeps everything else", async () => {
    await tenancy.bulkEditTeams(
      { idempotencyKey: idem(), teamIds: [A.d1.id], field: "level", level: "elite" },
      { authData: A.owner },
    );
    await tenancy.bulkEditTeams(
      { idempotencyKey: idem(), teamIds: [A.d1.id], field: "ageGroup", ageGroup: " U11 " },
      { authData: A.owner },
    );
    const row = (await teamsOf(A.owner)).get(A.d1.id)!;
    expect(row.team).toMatchObject({ level: "elite", ageGroup: "U11", name: "U10 Owls" });
    expect(row.headCoach).toBe("Omar Head");
  });

  it("refuses a bad value for the whole request", async () => {
    const as = { authData: A.owner };
    expect(
      await code(
        tenancy.bulkEditTeams(
          { idempotencyKey: idem(), teamIds: [A.d1.id], field: "level", level: "pro" },
          as,
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        tenancy.bulkEditTeams(
          { idempotencyKey: idem(), teamIds: [A.d1.id], field: "capacity", capacity: -1 },
          as,
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        tenancy.bulkEditTeams(
          { idempotencyKey: idem(), teamIds: [], field: "level", level: "elite" },
          as,
        ),
      ),
    ).toBe("invalid_argument");
    // A coach from another academy isn't on this staff list.
    expect(
      await code(
        tenancy.bulkEditTeams(
          {
            idempotencyKey: idem(),
            teamIds: [A.d1.id],
            field: "headCoach",
            headCoachStaffId: B.nadia.staffId,
          },
          as,
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("checks structure.edit per team: outside the caller's branch answers not_found", async () => {
    // An admin of Downtown only (the team's parent node is the branch).
    const downtownPath = A.d1.scopePath.split(".").slice(0, -1).join(".");
    const admin = authAs({ tenantID: A.tenantId, grants: [grant("admin", downtownPath)] });
    const r = await tenancy.bulkEditTeams(
      {
        idempotencyKey: idem(),
        teamIds: [A.d2.id, A.m1.id],
        field: "capacity",
        capacity: 18,
      },
      { authData: admin },
    );
    expect(r.results).toEqual([
      { teamId: A.d2.id, outcome: "updated", reason: null },
      { teamId: A.m1.id, outcome: "not_found", reason: null },
    ]);
    const after = await teamsOf(A.owner);
    expect(after.get(A.d2.id)!.team.capacity).toBe(18);
    expect(after.get(A.m1.id)!.team.capacity).toBe(20);

    // A role without structure.edit changes nothing.
    const manager = authAs({ tenantID: A.tenantId, grants: [grant("branch_manager", A.rootPath)] });
    const none = await tenancy.bulkEditTeams(
      { idempotencyKey: idem(), teamIds: [A.d1.id], field: "capacity", capacity: 5 },
      { authData: manager },
    );
    expect(none).toEqual({
      results: [{ teamId: A.d1.id, outcome: "not_found", reason: null }],
      updated: 0,
    });
  });

  it("another academy's team ids answer not_found and stay untouched", async () => {
    const r = await tenancy.bulkEditTeams(
      { idempotencyKey: idem(), teamIds: [B.d1.id, A.d1.id], field: "capacity", capacity: 30 },
      { authData: A.owner },
    );
    expect(r.results.map((x) => [x.teamId, x.outcome])).toEqual([
      [B.d1.id, "not_found"],
      [A.d1.id, "updated"],
    ]);
    expect((await teamsOf(B.owner)).get(B.d1.id)!.team.capacity).toBe(16);
  });

  it("a new head coach goes through the vetting gate; the previous head stays as assistant", async () => {
    const r = await tenancy.bulkEditTeams(
      {
        idempotencyKey: idem(),
        teamIds: [A.d1.id, A.d2.id],
        field: "headCoach",
        headCoachStaffId: A.nadia.staffId,
      },
      { authData: A.owner },
    );
    expect(r.updated).toBe(2);
    const rows = await teamsOf(A.owner);
    expect(rows.get(A.d1.id)!.headCoach).toBe("Nadia Coach");
    const staff = await tenancy.adminStaff({ authData: A.owner });
    const omar = staff.staff.find((s) => s.staff.id === A.omar.staffId)!;
    expect(omar.teams.find((t) => t.id === A.d1.id)?.role).not.toBe("head_coach");
    expect(omar.teams.some((t) => t.id === A.d1.id)).toBe(true);

    const blocked = await tenancy.bulkEditTeams(
      {
        idempotencyKey: idem(),
        teamIds: [A.m1.id],
        field: "headCoach",
        headCoachStaffId: A.uma.staffId,
      },
      { authData: A.owner },
    );
    expect(blocked.updated).toBe(0);
    expect(blocked.results[0]).toMatchObject({ outcome: "refused" });
    expect(blocked.results[0]!.reason).toBeTruthy();
    expect((await teamsOf(A.owner)).get(A.m1.id)!.headCoach).toBe("Omar Head");
  });
});

describe("applyTeamField", () => {
  const input = {
    teamId: "team_x",
    name: "U9",
    sportKey: "football",
    ageGroup: "U9",
    level: "foundation",
    capacity: 10,
    status: "active" as const,
    seasonId: null,
    ageRule: null,
    registrationWindow: null,
    plan: null,
    coaches: [
      { staffId: "staff_a", role: "head_coach" as const },
      { staffId: "staff_b", role: "assistant" as const },
    ],
  };
  it("promotes an assistant without listing them twice", () => {
    expect(applyTeamField(input, "headCoach", "staff_b")!.coaches).toEqual([
      { staffId: "staff_b", role: "head_coach" },
      { staffId: "staff_a", role: "assistant" },
    ]);
  });
  it("answers null when the value is already set", () => {
    expect(applyTeamField(input, "headCoach", "staff_a")).toBeNull();
    expect(applyTeamField(input, "capacity", 10)).toBeNull();
  });
});
