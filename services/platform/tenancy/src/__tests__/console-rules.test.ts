import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../lib/testing";
import { clearStaff } from "../../../../care/safety/src/__tests__/testing";

/*
 * Console structure rules against the real handlers (ported from the retired fixture suite):
 * who may read / write, season transitions with their reasons, rollover targets, closed-season
 * refusals, the sport overlay (registry-only, terminology flowing into tenantContext) and the
 * branch editor's guards.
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
  const org = s.organizations[0]!.organization.scopeId;
  const regionId = s.regions[0]!.id;
  const season = async (name: string, startsOn: string, endsOn: string, status: string[]) => {
    const created = await tenancy.createSeason(
      {
        idempotencyKey: idem(),
        name,
        startsOn,
        endsOn,
        ageCutoff: `${startsOn.slice(0, 4)}-12-31`,
      },
      as,
    );
    for (const st of status)
      await tenancy.updateSeasonStatus(
        { idempotencyKey: idem(), seasonId: created.id, status: st },
        as,
      );
    return created.id;
  };
  const prev = await season("2025/26", "2025-09-01", "2026-06-30", ["active", "closed"]);
  const current = await season("2026/27", "2026-09-01", "2027-06-30", ["active"]);
  const next = await season("2027/28", "2027-09-01", "2028-06-30", []);
  const branch = (name: string, sports: string[]) =>
    tenancy.upsertBranch(
      {
        idempotencyKey: idem(),
        organizationScopeId: org,
        regionId,
        name,
        address: "Al Wasl Rd",
        city: "Dubai",
        sports,
        capacity: 100,
        facilities: [],
      },
      as,
    );
  const downtown = await branch("Downtown", ["football", "tennis"]);
  const marina = await branch("Marina", ["swimming"]);
  const staff = await tenancy.saveStaff(
    { userId: null, name: "Omar Head", title: "Head coach", email: "omar@example.test" },
    as,
  );
  await clearStaff([staff.staffId], as);
  const team = await tenancy.upsertTeam(
    {
      idempotencyKey: idem(),
      branchScopeId: downtown.scopeId,
      seasonId: current,
      name: "U10 Boys",
      sportKey: "football",
      ageGroup: "U10",
      level: "development",
      capacity: 16,
      coaches: [{ staffId: staff.staffId, role: "head_coach" }],
    },
    as,
  );
  return { ...t, owner, org, regionId, prev, current, next, downtown, marina, team };
}

let A: Awaited<ReturnType<typeof academy>>;
let viewer: AuthData;

beforeAll(async () => {
  A = await academy("crul");
  // Backend: front desk holds no structure.view, so the "reads but can't write" role is a branch manager.
  viewer = authAs({ tenantID: A.tenantId, grants: [grant("branch_manager", A.rootPath)] });
});

describe("authorization", () => {
  it("families and coaches can't read the console structure", async () => {
    for (const who of [
      authAs({ tenantID: A.tenantId, grants: [grant("guardian", A.rootPath)] }),
      authAs({ tenantID: A.tenantId, grants: [grant("coach", A.team.scopePath)] }),
    ]) {
      const as = { authData: who };
      expect(await code(tenancy.adminStructure(as))).toBe("permission_denied");
      expect(await code(tenancy.adminSeasons(as))).toBe("permission_denied");
      expect(await code(tenancy.adminSports(as))).toBe("permission_denied");
    }
  });

  it("a branch manager reads but may not write", async () => {
    const as = { authData: viewer };
    expect((await tenancy.adminStructure(as)).canManage).toBe(false);
    expect((await tenancy.adminSeasons(as)).canManage).toBe(false);
    // Thunks: each write starts only when awaited, so none rejects unobserved.
    const writes: Array<() => Promise<unknown>> = [
      () =>
        tenancy.createSeason(
          {
            idempotencyKey: idem(),
            name: "2030/31",
            startsOn: "2030-09-01",
            endsOn: "2031-06-30",
            ageCutoff: "2030-12-31",
          },
          as,
        ),
      () =>
        tenancy.updateSeasonStatus(
          { idempotencyKey: idem(), seasonId: A.current, status: "closed" },
          as,
        ),
      () =>
        tenancy.upsertRegistrationWindow(
          {
            idempotencyKey: idem(),
            seasonId: A.next,
            name: "X",
            opensAt: "2027-05-01T00:00:00Z",
            closesAt: "2027-06-01T00:00:00Z",
            capacity: 5,
            scope: { kind: "season" },
          },
          as,
        ),
      () =>
        tenancy.upsertAgeRule(
          { idempotencyKey: idem(), seasonId: A.next, ageGroup: "U9", minAge: 7, maxAge: 8 },
          as,
        ),
      () =>
        tenancy.rolloverSeason(
          { idempotencyKey: idem(), fromSeasonId: A.current, toSeasonId: A.next },
          as,
        ),
      () =>
        tenancy.setSportEnabled({ idempotencyKey: idem(), sportKey: "karate", enabled: true }, as),
      () =>
        tenancy.setSportTerminology(
          { idempotencyKey: idem(), sportKey: "football", terminology: { event: "Fixture" } },
          as,
        ),
      () =>
        tenancy.upsertBranch(
          {
            idempotencyKey: idem(),
            organizationScopeId: A.org,
            regionId: A.regionId,
            name: "New",
            address: "",
            city: "Dubai",
            sports: ["tennis"],
            capacity: null,
            facilities: [],
          },
          as,
        ),
    ];
    for (const w of writes) expect(await code(w())).toBe("permission_denied");
  });
});

describe("seasons", () => {
  it("lists seasons with their allowed transitions and the reason one is blocked", async () => {
    const { seasons } = await tenancy.adminSeasons({ authData: A.owner });
    const byId = new Map(seasons.map((r) => [r.season.id, r]));
    expect(byId.get(A.prev)!.season.status).toBe("closed");
    expect(byId.get(A.current)!.season.status).toBe("active");
    expect(byId.get(A.next)!.season.status).toBe("upcoming");
    expect(byId.get(A.current)!.transitions).toEqual([{ to: "closed", blockedReason: null }]);
    // Another season is active in the same organization → activation is blocked, with the reason.
    expect(byId.get(A.next)!.transitions[0]!.blockedReason).toMatch(/still active/);
  });

  it("season detail names the rollover targets; an unknown season is not_found", async () => {
    const as = { authData: A.owner };
    const d = await tenancy.adminSeason({ id: A.current }, as);
    expect(d.rolloverTargets.map((t) => t.id)).toEqual([A.next]);
    expect(d.teams.map((t) => t.team.id)).toEqual([A.team.id]);
    expect(await code(tenancy.adminSeason({ id: newPublicId("season") }, as))).toBe("not_found");
  });

  it("creates upcoming seasons in the default organization and rejects overlaps", async () => {
    const as = { authData: A.owner };
    const s = await tenancy.createSeason(
      {
        idempotencyKey: idem(),
        name: "2028/29",
        startsOn: "2028-09-01",
        endsOn: "2029-06-30",
        ageCutoff: "2028-12-31",
      },
      as,
    );
    expect(s).toMatchObject({ status: "upcoming", organizationScopeId: A.org });
    expect(
      await code(
        tenancy.createSeason(
          {
            idempotencyKey: idem(),
            name: "Overlap",
            startsOn: "2027-01-01",
            endsOn: "2027-12-31",
            ageCutoff: "2027-12-31",
          },
          as,
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("a closed season's windows and age rules are fixed; age groups keep their bounds", async () => {
    const as = { authData: A.owner };
    expect(
      await code(
        tenancy.upsertRegistrationWindow(
          {
            idempotencyKey: idem(),
            seasonId: A.prev,
            name: "Late",
            opensAt: "2025-08-01T00:00:00Z",
            closesAt: "2025-09-01T00:00:00Z",
            capacity: 10,
            scope: { kind: "season" },
          },
          as,
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        tenancy.upsertAgeRule(
          { idempotencyKey: idem(), seasonId: A.prev, ageGroup: "U14", minAge: 12, maxAge: 13 },
          as,
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        tenancy.upsertAgeRule(
          { idempotencyKey: idem(), seasonId: A.next, ageGroup: "U14", minAge: 12, maxAge: 14 },
          as,
        ),
      ),
    ).toBe("invalid_argument");
  });
});

describe("season transitions", () => {
  it("walks the machine, enforces one active season, and replays a transition by key", async () => {
    const S = await academy("cmach");
    const as = { authData: S.owner };
    const to = (seasonId: string, status: string, key = idem()) =>
      tenancy.updateSeasonStatus({ idempotencyKey: key, seasonId, status }, as);
    expect(await code(to(S.next, "active"))).toBe("failed_precondition");
    expect(await code(to(S.next, "closed"))).toBe("failed_precondition");
    expect(await code(to(S.prev, "active"))).toBe("failed_precondition");

    const key = idem();
    const closed = await to(S.current, "closed", key);
    expect(closed.status).toBe("closed");
    expect(await to(S.current, "closed", key)).toEqual(closed);
    expect(await code(to(S.current, "closed"))).toBe("failed_precondition");

    expect((await to(S.next, "active")).status).toBe("active");
    expect((await to(S.prev, "archived")).status).toBe("archived");
    expect(await code(to(S.prev, "closed"))).toBe("failed_precondition");
  });
});

describe("sport overlay", () => {
  it("enables and disables an unused sport; only registry sports", async () => {
    const as = { authData: A.owner };
    expect(
      await tenancy.setSportEnabled(
        { idempotencyKey: idem(), sportKey: "karate", enabled: true },
        as,
      ),
    ).toMatchObject({ sportKey: "karate", enabled: true });
    const karate = (await tenancy.adminSports(as)).sports.find((s) => s.sportKey === "karate")!;
    expect(karate).toMatchObject({
      enabled: true,
      activeEnrollments: 0,
      disableBlockedReason: null,
    });
    expect(
      (
        await tenancy.setSportEnabled(
          { idempotencyKey: idem(), sportKey: "karate", enabled: false },
          as,
        )
      ).enabled,
    ).toBe(false);
    expect((await tenancy.adminSports(as)).sports.some((s) => s.sportKey === "generic")).toBe(
      false,
    );
    expect(
      await code(
        tenancy.setSportEnabled({ idempotencyKey: idem(), sportKey: "generic", enabled: true }, as),
      ),
    ).toBe("invalid_argument");
  });

  it("overrides terminology and it flows through to tenantContext; {} restores the registry", async () => {
    const as = { authData: A.owner };
    const row = await tenancy.setSportTerminology(
      { idempotencyKey: idem(), sportKey: "football", terminology: { event: " Fixture " } },
      as,
    );
    expect(row).toMatchObject({
      sportKey: "football",
      enabled: true,
      terminology: { event: "Fixture" },
    });
    const ctx = await tenancy.tenantContext(as);
    expect(ctx.tenant.sports.find((s) => s.sportKey === "football")?.terminology).toMatchObject({
      event: "Fixture",
    });
    expect(
      (await tenancy.adminSports(as)).sports.find((s) => s.sportKey === "football")?.terminology
        .event,
    ).toBe("Fixture");
    expect(
      await code(
        tenancy.setSportTerminology(
          { idempotencyKey: idem(), sportKey: "football", terminology: { event: "" } },
          as,
        ),
      ),
    ).toBe("invalid_argument");
    const cleared = await tenancy.setSportTerminology(
      { idempotencyKey: idem(), sportKey: "football", terminology: {} },
      as,
    );
    expect(cleared.terminology).toBeUndefined();
  });
});

describe("branches", () => {
  it("creates a branch with a scope node and trimmed facilities", async () => {
    const as = { authData: A.owner };
    const b = await tenancy.upsertBranch(
      {
        idempotencyKey: idem(),
        organizationScopeId: A.org,
        regionId: A.regionId,
        name: "Jeddah Corniche Pool",
        address: "Corniche Rd",
        city: "Jeddah",
        sports: ["swimming"],
        capacity: 50,
        facilities: ["25m pool", " "],
      },
      as,
    );
    expect(b.facilities).toEqual(["25m pool"]);
    const node = (await tenancy.context(as)).scopes.find((s) => s.id === b.scopeId)!;
    expect(node).toMatchObject({ type: "branch" });
    expect(node.path).toMatch(/\.jeddah_corniche_pool$/);
  });

  it("edits a branch and guards its teams", async () => {
    const as = { authData: A.owner };
    const base = {
      scopeId: A.downtown.scopeId,
      organizationScopeId: A.org,
      regionId: A.regionId,
      name: A.downtown.name,
      address: A.downtown.address,
      city: A.downtown.city,
      sports: A.downtown.sports,
      capacity: A.downtown.capacity,
      facilities: A.downtown.facilities,
    };
    const edited = await tenancy.upsertBranch(
      { ...base, idempotencyKey: idem(), facilities: ["Café"] },
      as,
    );
    expect(edited.facilities).toEqual(["Café"]);
    // U10 Boys still plays football here.
    expect(
      await code(tenancy.upsertBranch({ ...base, idempotencyKey: idem(), sports: ["tennis"] }, as)),
    ).toBe("failed_precondition");
    expect(
      await code(
        tenancy.upsertBranch(
          { ...base, idempotencyKey: idem(), regionId: newPublicId("region") },
          as,
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(tenancy.upsertBranch({ ...base, idempotencyKey: idem(), name: "Marina" }, as)),
    ).toBe("invalid_argument");
    expect(
      await code(
        tenancy.upsertBranch(
          { ...base, idempotencyKey: idem(), scopeId: newPublicId("scope") },
          as,
        ),
      ),
    ).toBe("not_found");
  });

  it("moves a branch to another organization with its teams (S.86)", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Orgs group",
      slug: testSlug("orgs"),
      name: "Orgs academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [{ sportKey: "football", enabled: true }],
      flags: {},
      scopeConfig: { enabled: ["academy", "organization", "branch", "team"] },
    });
    const as = {
      authData: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }),
    };
    const root = await tenancy.rootScope(as);
    const org = (name: string) =>
      tenancy.saveScopeNode(
        { idempotencyKey: idem(), type: "organization", parentId: root.id, name },
        as,
      );
    const north = await org("North");
    const south = await org("South");
    const regionId = (await tenancy.adminStructure(as)).regions[0]!.id;
    const draft = {
      organizationScopeId: north.id,
      regionId,
      name: "Harbour",
      address: "Port Rd",
      city: "Dubai",
      sports: ["football"],
      capacity: 40,
      facilities: [],
    };
    const branch = await tenancy.upsertBranch({ ...draft, idempotencyKey: idem() }, as);
    const team = await tenancy.upsertTeam(
      {
        idempotencyKey: idem(),
        branchScopeId: branch.scopeId,
        seasonId: null,
        name: "U12 Mixed",
        sportKey: "football",
        ageGroup: "U12",
        level: "development",
        capacity: 16,
        coaches: [],
      },
      as,
    );

    const moved = await tenancy.upsertBranch(
      { ...draft, idempotencyKey: idem(), scopeId: branch.scopeId, organizationScopeId: south.id },
      as,
    );
    expect(moved.organizationScopeId).toBe(south.id);
    const scopes = (await tenancy.context(as)).scopes;
    const node = (id: string) => scopes.find((s) => s.id === id)!;
    expect(node(branch.scopeId).path).toBe(`${node(south.id).path}.harbour`);
    expect(node(team.scopeId).path.startsWith(`${node(south.id).path}.harbour.`)).toBe(true);
    const s = await tenancy.adminStructure(as);
    const southBoard = s.organizations.find((o) => o.organization.scopeId === south.id)!;
    expect(southBoard.branches.map((b) => b.branch.scopeId)).toEqual([branch.scopeId]);
    expect(s.organizations.find((o) => o.organization.scopeId === north.id)!.branches).toEqual([]);
  });
});
