import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import type { AuthData } from "../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../lib/testing";
import { getOrm } from "./orm";

/*
 * The console structure screens (console.ts): structure, seasons, sports, branches, regions,
 * teams, staff, the coach's teams — plus tenant isolation for structure_regions /
 * structure_nodes (a second academy sees none of the first's; RLS fail-closed).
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
  const owner = authAs({
    tenantID: t.tenantId,
    grants: [grant("owner", t.rootPath)],
    name: "Olivia",
  });
  return { ...t, owner };
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;
let coach: AuthData;
let branchId: string;
let teamId: string;
let seasonId: string;
let staffId: string;

beforeAll(async () => {
  A = await academy("con");
  B = await academy("conb");
  const as = { authData: A.owner };
  const regions = await tenancy.adminStructure(as);
  const branch = await tenancy.upsertBranch(
    {
      idempotencyKey: idem(),
      organizationScopeId: regions.organizations[0]!.organization.scopeId,
      regionId: regions.regions[0]!.id,
      name: "Downtown",
      address: "Al Wasl Rd",
      city: "Dubai",
      sports: ["football"],
      capacity: 120,
      facilities: ["2 pitches"],
    },
    as,
  );
  branchId = branch.scopeId;
  const s = await tenancy.saveStaff(
    { userId: null, name: "Omar Head", title: "Head coach", email: "omar@example.test" },
    as,
  );
  staffId = s.staffId;
  const season = await tenancy.createSeason(
    {
      idempotencyKey: idem(),
      name: "2026/27",
      startsOn: "2026-09-01",
      endsOn: "2027-06-30",
      ageCutoff: "2026-12-31",
    },
    as,
  );
  seasonId = season.id;
  await tenancy.updateSeasonStatus({ idempotencyKey: idem(), seasonId, status: "active" }, as);
  const team = await tenancy.upsertTeam(
    {
      idempotencyKey: idem(),
      branchScopeId: branchId,
      seasonId,
      name: "U10 Lions",
      sportKey: "football",
      ageGroup: "U10",
      level: "development",
      capacity: 18,
      coaches: [{ staffId, role: "head_coach" }],
    },
    as,
  );
  teamId = team.id;
  coach = authAs({
    tenantID: A.tenantId,
    grants: [grant("head_coach", team.scopePath)],
    name: "Omar Head",
  });
});

describe("console structure", () => {
  it("structure: organization → branch (with its profile) → team with coach and season", async () => {
    const s = await tenancy.adminStructure({ authData: A.owner });
    expect(s.canManage).toBe(true);
    expect(s.regions[0]).toMatchObject({ currency: "AED", branchCount: 1 });
    const b = s.organizations[0]!.branches.find((x) => x.branch.scopeId === branchId)!;
    expect(b.branch).toMatchObject({ city: "Dubai", capacity: 120, sports: ["football"] });
    expect(b.teams[0]).toMatchObject({ seasonName: "2026/27", headCoach: "Omar Head" });
    expect(s.organizations[0]!.activeSeason?.id).toBe(seasonId);
  });

  it("seasons: list with transitions, detail with its teams; a second active season is refused", async () => {
    const list = await tenancy.adminSeasons({ authData: A.owner });
    const row = list.seasons.find((x) => x.season.id === seasonId)!;
    expect(row).toMatchObject({
      teamCount: 1,
      season: { status: "active", ageCutoff: "2026-12-31" },
    });
    const detail = await tenancy.adminSeason({ id: seasonId }, { authData: A.owner });
    expect(detail.teams.map((t) => t.team.id)).toEqual([teamId]);
    const next = await tenancy.createSeason(
      {
        idempotencyKey: idem(),
        name: "2027/28",
        startsOn: "2027-09-01",
        endsOn: "2028-06-30",
        ageCutoff: "2027-12-31",
      },
      { authData: A.owner },
    );
    expect(
      await code(
        tenancy.updateSeasonStatus(
          { idempotencyKey: idem(), seasonId: next.id, status: "active" },
          { authData: A.owner },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("sports: the registry with the overlay; enabling / terminology are owner writes", async () => {
    const s = await tenancy.adminSports({ authData: A.owner });
    expect(s.sports.find((x) => x.sportKey === "football")).toMatchObject({
      enabled: true,
      teamCount: 1,
    });
    const r = await tenancy.setSportEnabled(
      { idempotencyKey: idem(), sportKey: "tennis", enabled: true },
      { authData: A.owner },
    );
    expect(r).toMatchObject({ sportKey: "tennis", enabled: true });
    expect(
      await code(
        tenancy.setSportEnabled(
          { idempotencyKey: idem(), sportKey: "tennis", enabled: false },
          { authData: coach },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("teams + staff: rows with branch and head coach; the coach sees their team", async () => {
    const t = await tenancy.adminTeams({ authData: A.owner });
    expect(t.teams[0]).toMatchObject({ branchName: "Downtown", headCoach: "Omar Head" });
    const staff = await tenancy.adminStaff({ authData: A.owner });
    expect(staff.staff[0]).toMatchObject({
      email: "omar@example.test",
      staff: { title: "head_coach" },
      teams: [{ id: teamId, role: "head_coach" }],
    });
    const mine = await tenancy.myTeams({ authData: coach });
    expect(mine.teams.map((x) => x.team.id)).toEqual([teamId]);
    const detail = await tenancy.teamDetail({ teamId }, { authData: coach });
    expect(detail.coaches[0]).toMatchObject({ displayName: "Omar Head", role: "head_coach" });
  });

  it("regions: a region node takes a branch and gives it back; archive refuses while it holds one", async () => {
    const root = (await tenancy.adminRegions({ authData: A.owner })).parents[0]!;
    const region = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "region", parentId: root.id, name: "Gulf" },
      { authData: A.owner },
    );
    const board = await tenancy.moveBranchToRegion(
      { idempotencyKey: idem(), branchId, regionId: region.id },
      { authData: A.owner },
    );
    expect(board.regions.find((r) => r.node.id === region.id)?.branchCount).toBe(1);
    expect(
      await code(
        tenancy.archiveRegion(
          { idempotencyKey: idem(), regionId: region.id },
          { authData: A.owner },
        ),
      ),
    ).toBe("failed_precondition");
    const back = await tenancy.moveBranchToRegion(
      { idempotencyKey: idem(), branchId, regionId: null },
      { authData: A.owner },
    );
    expect(back.unassigned.map((b) => b.scopeId)).toContain(branchId);
    const archived = await tenancy.archiveRegion(
      { idempotencyKey: idem(), regionId: region.id },
      { authData: A.owner },
    );
    expect(archived.status).toBe("archived");
  });
});

describe("console structure isolation", () => {
  it("academy B sees none of A's branches, teams, seasons or staff; A's ids are not_found", async () => {
    const as = { authData: B.owner };
    const s = await tenancy.adminStructure(as);
    expect(s.organizations.flatMap((o) => o.branches).map((b) => b.branch.scopeId)).not.toContain(
      branchId,
    );
    expect((await tenancy.adminTeams(as)).teams).toEqual([]);
    expect((await tenancy.adminStaff(as)).staff).toEqual([]);
    expect(await code(tenancy.adminSeason({ id: seasonId }, as))).toBe("not_found");
    expect(await code(tenancy.teamDetail({ teamId }, as))).toBe("not_found");
    expect(
      await code(
        tenancy.upsertBranch(
          {
            idempotencyKey: idem(),
            scopeId: branchId,
            organizationScopeId: s.organizations[0]!.organization.scopeId,
            regionId: s.regions[0]!.id,
            name: "Hijack",
            address: "",
            city: "Dubai",
            sports: ["football"],
            capacity: null,
            facilities: [],
          },
          as,
        ),
      ),
    ).toBe("not_found");
  });

  it("RLS fail-closed: structure_nodes / structure_regions without a tenant return zero rows", async () => {
    const orm = await getOrm();
    for (const t of ["structure_nodes", "structure_regions"]) {
      const rows = await orm.em
        .fork()
        .getConnection()
        .execute(`SELECT count(*)::int AS n FROM ${t}`);
      expect({ table: t, n: rows[0]?.n }).toEqual({ table: t, n: 0 });
    }
    // …and inside B's tenant, none of A's branch profile.
    const mine = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM structure_nodes`),
    );
    expect(mine[0]?.n).toBe(0);
  });
});
