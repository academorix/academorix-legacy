import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, iam, identity, reports, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { clearStaff } from "../../../../../../care/safety/src/__tests__/testing";
import { getOrm } from "../../../database/orm";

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
  await clearStaff([staffId], as);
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
  // api-e2e (ACA-482): a refused team create left a live, empty team scope under the branch.
  it("a team refused for its capacity or name writes no scope node", async () => {
    const liveTeams = async () => {
      const orm = await getOrm();
      const [r] = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
        em.execute<{ n: number }[]>(
          "SELECT count(*)::int AS n FROM scopes WHERE type = 'team' AND status <> 'archived'",
        ),
      );
      return r!.n;
    };
    const before = await liveTeams();
    const base = {
      branchScopeId: branchId,
      seasonId,
      name: "Refused",
      sportKey: "football",
      ageGroup: "U12",
      level: "development",
      capacity: 10,
      coaches: [],
    };
    for (const bad of [{ capacity: -4 }, { capacity: 10.5 }, { name: "  " }])
      expect(
        await code(
          tenancy.upsertTeam({ idempotencyKey: idem(), ...base, ...bad }, { authData: A.owner }),
        ),
      ).toBe("invalid_argument");
    expect(await liveTeams()).toBe(before);
  });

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

  it("sports: the attribute subset is validated, kept across relabels, and clears when full", async () => {
    const set = (keys: string[], authData = A.owner) =>
      tenancy.setSportAttributes(
        { idempotencyKey: idem(), sportKey: "football", activeAttributeKeys: keys },
        { authData },
      );
    expect(await code(set(["free50"]))).toBe("invalid_argument");
    expect(await code(set([]))).toBe("invalid_argument");
    expect(await code(set(["pac"], coach))).toBe("permission_denied");

    expect(await set(["sho", "pac"])).toMatchObject({ activeAttributeKeys: ["pac", "sho"] });
    await tenancy.setSportTerminology(
      { idempotencyKey: idem(), sportKey: "football", terminology: { event: "Fixture" } },
      { authData: A.owner },
    );
    const row = (await tenancy.adminSports({ authData: A.owner })).sports.find(
      (s) => s.sportKey === "football",
    )!;
    expect(row.activeAttributeKeys).toEqual(["pac", "sho"]);
    expect(row.attributes.length).toBeGreaterThan(2);

    const all = await set(row.attributes.map((a) => a.key));
    expect(all.activeAttributeKeys).toBeUndefined();
    expect(all.terminology).toMatchObject({ event: "Fixture" });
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
    // api-e2e (ACA-482): a guardian's grant is on the root; it opened every team's detail.
    const guardian = authAs({ tenantID: A.tenantId, grants: [grant("guardian", A.rootPath)] });
    expect(await code(tenancy.teamDetail({ teamId }, { authData: guardian }))).toBe("not_found");
  });

  it("staff search: name or email hits for staff viewers; empty for a coach and for academy B", async () => {
    const hits = (await tenancy.searchStaff({ q: "omar h" }, { authData: A.owner })).items;
    expect(hits).toEqual([
      { kind: "staff", id: staffId, title: "Omar Head", subtitle: "head_coach" },
    ]);
    expect(
      (await tenancy.searchStaff({ q: "omar@example" }, { authData: A.owner })).items.map(
        (h) => h.id,
      ),
    ).toEqual([staffId]);
    // LIKE wildcards are literal text, not "match everyone".
    expect((await tenancy.searchStaff({ q: "%_" }, { authData: A.owner })).items).toEqual([]);
    expect((await tenancy.searchStaff({ q: "omar" }, { authData: coach })).items).toEqual([]);
    expect((await tenancy.searchStaff({ q: "omar" }, { authData: B.owner })).items).toEqual([]);
    expect(await code(tenancy.searchStaff({ q: "o" }, { authData: A.owner }))).toBe(
      "invalid_argument",
    );
    expect(await code(tenancy.searchStaff({ q: "omar", limit: 11 }, { authData: A.owner }))).toBe(
      "invalid_argument",
    );
  });

  // Ported from the retired fixture adapter's assistant tests ("the coach console").
  it("a coach is refused academy-wide data: structure, staff, invoices, the owner snapshot", async () => {
    expect(await code(tenancy.adminStructure({ authData: coach }))).toBe("permission_denied");
    expect(await code(tenancy.adminStaff({ authData: coach }))).toBe("permission_denied");
    expect(await code(commerce.adminInvoices({}, { authData: coach }))).toBe("permission_denied");
    expect(await code(reports.ownerSnapshot({ authData: coach }))).toBe("permission_denied");
  });

  it("regions: a region node takes a branch and gives it back; archive refuses while it holds one", async () => {
    const root = (await tenancy.adminRegions({ authData: A.owner })).parents[0]!;
    // Its own branch: the two moves publish scopeChanged, and iam rewrites grant paths from
    // them asynchronously (and unordered), so moving the shared branch could relocate a grant
    // a later test gives at it.
    const st = await tenancy.adminStructure({ authData: A.owner });
    const { scopeId: branchIdInner } = await tenancy.upsertBranch(
      {
        idempotencyKey: idem(),
        organizationScopeId: st.organizations[0]!.organization.scopeId,
        regionId: st.regions[0]!.id,
        name: "Marina",
        address: "Marina Walk",
        city: "Dubai",
        sports: ["football"],
        capacity: 40,
        facilities: [],
      },
      { authData: A.owner },
    );
    const region = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "region", parentId: root.id, name: "Gulf" },
      { authData: A.owner },
    );
    const board = await tenancy.moveBranchToRegion(
      { idempotencyKey: idem(), branchId: branchIdInner, regionId: region.id },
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
      { idempotencyKey: idem(), branchId: branchIdInner, regionId: null },
      { authData: A.owner },
    );
    expect(back.unassigned.map((b) => b.scopeId)).toContain(branchIdInner);
    const archived = await tenancy.archiveRegion(
      { idempotencyKey: idem(), regionId: region.id },
      { authData: A.owner },
    );
    expect(archived.status).toBe("archived");
  });
});

// Ported from the retired fixture adapter's console-pages tests ("regions").
describe("regions: level and access", () => {
  it("a region needs the Region level turned on", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "noreg group",
      slug: testSlug("noreg"),
      name: "noreg academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
    const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
    expect((await tenancy.adminRegions({ authData: owner })).levelEnabled).toBe(false);
    expect(
      await code(
        tenancy.saveScopeNode(
          { idempotencyKey: idem(), type: "region", parentId: t.rootScopeId, name: "UAE" },
          { authData: owner },
        ),
      ),
    ).toBe("failed_precondition");
  });

  // The fixture let the front desk read regions; the backend gives `structure.view` to branch
  // managers (and owners / admins), not the desk — so the reader here is a branch manager.
  it("a branch manager reads; only owners and admins write; the desk and a coach can't open it", async () => {
    const bm = authAs({ tenantID: A.tenantId, grants: [grant("branch_manager", A.rootPath)] });
    const board = await tenancy.adminRegions({ authData: bm });
    expect(board.canManage).toBe(false);
    expect(
      await code(
        tenancy.saveScopeNode(
          { idempotencyKey: idem(), type: "region", parentId: A.rootScopeId, name: "X" },
          { authData: bm },
        ),
      ),
    ).toBe("permission_denied");
    const desk = authAs({ tenantID: A.tenantId, grants: [grant("front_desk", A.rootPath)] });
    expect(await code(tenancy.adminRegions({ authData: desk }))).toBe("permission_denied");
    expect(await code(tenancy.adminRegions({ authData: coach }))).toBe("permission_denied");
  });
});

describe("season rules: registration windows, age rules, rollover", () => {
  const win = (over: Record<string, unknown> = {}) => ({
    idempotencyKey: idem(),
    seasonId,
    name: "Early bird",
    opensAt: "2026-06-01T00:00:00.000Z",
    closesAt: "2026-08-15T00:00:00.000Z",
    capacity: 40,
    scope: { kind: "season" as const },
    ...over,
  });

  it("windows: create, edit, idempotent replay, validation, and the season summary", async () => {
    const as = { authData: A.owner };
    const input = win();
    const w = await tenancy.upsertRegistrationWindow(input, as);
    expect(w).toMatchObject({ name: "Early bird", capacity: 40, registered: 0, state: "closed" });
    expect(w.id).toMatch(/^win_/);
    expect(w.scopeLabel).toBe("Whole season");
    expect((await tenancy.upsertRegistrationWindow(input, as)).id).toBe(w.id);
    const edited = await tenancy.upsertRegistrationWindow(
      win({ windowId: w.id, name: "Early bird+", capacity: null }),
      as,
    );
    expect(edited).toMatchObject({ id: w.id, name: "Early bird+", capacity: null });
    const team = await tenancy.upsertRegistrationWindow(
      win({ name: "Lions", scope: { kind: "team", teamId } }),
      as,
    );
    expect(team.scopeLabel).toBe("U10 Lions");
    const prog = await tenancy.upsertRegistrationWindow(
      win({ name: "Football", scope: { kind: "programme", sportKey: "football" } }),
      as,
    );
    expect(prog.scopeLabel).toBe("Football");

    const detail = await tenancy.adminSeason({ id: seasonId }, as);
    expect(detail.windows.map((x) => x.name).sort()).toEqual(["Early bird+", "Football", "Lions"]);
    const list = await tenancy.adminSeasons(as);
    const row = list.seasons.find((x) => x.season.id === seasonId)!;
    expect(row).toMatchObject({ windowCount: 3, registration: "closed" });
    expect(row.season.registrationOpensAt).toBe("2026-06-01T00:00:00.000Z");

    expect(await code(tenancy.upsertRegistrationWindow(win({ name: " " }), as))).toBe(
      "invalid_argument",
    );
    expect(
      await code(tenancy.upsertRegistrationWindow(win({ closesAt: "2026-05-01T00:00:00Z" }), as)),
    ).toBe("invalid_argument");
    expect(
      await code(
        tenancy.upsertRegistrationWindow(win({ windowId: "win_00000000000000000000000000" }), as),
      ),
    ).not.toBe("ok");
    expect(
      await code(
        tenancy.upsertRegistrationWindow(
          win({ scope: { kind: "programme", sportKey: "swimming" } }),
          as,
        ),
      ),
    ).toBe("invalid_argument");
    // a coach cannot write
    expect(await code(tenancy.upsertRegistrationWindow(win(), { authData: coach }))).toBe(
      "permission_denied",
    );
  });

  it("age rules: create with the season cut-off, one per group, edit, athletes counted", async () => {
    const as = { authData: A.owner };
    const r = await tenancy.upsertAgeRule(
      { idempotencyKey: idem(), seasonId, ageGroup: "u10", minAge: 8, maxAge: 9 },
      as,
    );
    expect(r).toMatchObject({ ageGroup: "U10", cutoff: "2026-12-31", minAge: 8, maxAge: 9 });
    expect(r.id).toMatch(/^agr_/);
    expect(
      await code(
        tenancy.upsertAgeRule(
          { idempotencyKey: idem(), seasonId, ageGroup: "U10", minAge: 8, maxAge: 9 },
          as,
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        tenancy.upsertAgeRule(
          { idempotencyKey: idem(), seasonId, ageGroup: "U10", minAge: 8, maxAge: 12 },
          as,
        ),
      ),
    ).toBe("invalid_argument");
    const edited = await tenancy.upsertAgeRule(
      {
        idempotencyKey: idem(),
        seasonId,
        ruleId: r.id,
        ageGroup: "U10",
        minAge: 7,
        maxAge: 9,
        cutoff: "2026-09-01",
      },
      as,
    );
    expect(edited).toMatchObject({ id: r.id, minAge: 7, cutoff: "2026-09-01" });
    const detail = await tenancy.adminSeason({ id: seasonId }, as);
    expect(detail.ageRules).toHaveLength(1);
    expect(detail.ageRules[0]).toMatchObject({ id: r.id, ageGroup: "U10", athletes: 0 });
  });

  it("rollover: preview, create next-season teams once, skip repeats, ageing out, closed refusals", async () => {
    const as = { authData: A.owner };
    const next = await tenancy.createSeason(
      {
        idempotencyKey: idem(),
        name: "2028/29",
        startsOn: "2028-09-01",
        endsOn: "2029-06-30",
        ageCutoff: "2028-12-31",
      },
      as,
    );
    const preview = await tenancy.adminRolloverPreview(
      { fromSeasonId: seasonId, toSeasonId: next.id },
      as,
    );
    expect(preview.to.id).toBe(next.id);
    const item = preview.items.find((i) => i.sourceTeamId === teamId)!;
    expect(item).toMatchObject({
      action: "create",
      name: "U12 Lions",
      ageGroup: "U12",
      branchName: "Downtown",
    });
    const input = { idempotencyKey: idem(), fromSeasonId: seasonId, toSeasonId: next.id };
    const r = await tenancy.rolloverSeason(input, as);
    expect(r.created.map((t) => t.name)).toEqual(["U12 Lions"]);
    expect(r.created[0]).toMatchObject({ seasonId: next.id, ageGroup: "U12", capacity: 18 });
    // the same request replays; a fresh one creates nothing (already there)
    expect((await tenancy.rolloverSeason(input, as)).created).toHaveLength(1);
    const again = await tenancy.rolloverSeason({ ...input, idempotencyKey: idem() }, as);
    expect(again.created).toEqual([]);
    expect(again.skipped.find((i) => i.sourceTeamId === teamId)?.reason).toBe("Already in 2028/29");
    expect((await tenancy.adminSeason({ id: next.id }, as)).teams.map((t) => t.team.name)).toEqual([
      "U12 Lions",
    ]);
    expect(
      await code(
        tenancy.rolloverSeason(
          { ...input, idempotencyKey: idem(), teamIds: ["tea_00000000000000000000000000"] },
          as,
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(tenancy.adminRolloverPreview({ fromSeasonId: next.id, toSeasonId: seasonId }, as)),
    ).toBe("failed_precondition");
    expect(
      await code(tenancy.rolloverSeason({ ...input, idempotencyKey: idem() }, { authData: coach })),
    ).toBe("permission_denied");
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

  it("season rules: B cannot read or write A's windows, age rules or rollover", async () => {
    const as = { authData: B.owner };
    expect(
      await code(
        tenancy.upsertRegistrationWindow(
          {
            idempotencyKey: idem(),
            seasonId,
            name: "x",
            opensAt: "2026-06-01T00:00:00Z",
            closesAt: "2026-08-01T00:00:00Z",
            capacity: null,
            scope: { kind: "season" },
          },
          as,
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        tenancy.upsertAgeRule(
          { idempotencyKey: idem(), seasonId, ageGroup: "U8", minAge: 6, maxAge: 7 },
          as,
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        tenancy.adminRolloverPreview({ fromSeasonId: seasonId, toSeasonId: seasonId }, as),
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

  it("RLS fail-closed: season-rule tables show a tenant only its own rows, and none without one", async () => {
    const orm = await getOrm();
    const C = await academy("rlsc"); // a tenant that has written nothing
    for (const t of ["structure_registration_windows", "structure_age_rules"]) {
      const sql = `SELECT count(*)::int AS n FROM ${t}`;
      const none = await orm.em.fork().getConnection().execute(sql);
      expect({ t, none: none[0]?.n }).toEqual({ t, none: 0 });
      const mine = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
        em.execute<{ n: number }[]>(sql),
      );
      expect(mine[0]?.n).toBeGreaterThan(0);
      const other = await withTenant(orm, { tenantID: C.tenantId }, (em) =>
        em.execute<{ n: number }[]>(sql),
      );
      expect({ t, c: other[0]?.n }).toEqual({ t, c: 0 });
    }
  });
});

describe("staff edit (S.7)", () => {
  it("renames and retitles; replay and same values are no-ops; coaches and B are refused", async () => {
    const input = { idempotencyKey: idem(), staffId, name: "Omar Haddad", title: "coach" };
    const saved = await tenancy.updateStaff(input, { authData: A.owner });
    expect(saved).toMatchObject({ id: staffId, displayName: "Omar Haddad", title: "coach" });
    expect(await tenancy.updateStaff(input, { authData: A.owner })).toEqual(saved);
    const same = await tenancy.updateStaff(
      { ...input, idempotencyKey: idem() },
      { authData: A.owner },
    );
    expect(same).toEqual(saved);
    const row = (await tenancy.adminStaff({ authData: A.owner })).staff.find(
      (s) => s.staff.id === staffId,
    );
    expect(row?.staff).toMatchObject({ displayName: "Omar Haddad", title: "coach" });
    expect(row?.teams.map((t) => t.id)).toEqual([teamId]);
    const bad = (patch: Partial<typeof input>, authData: AuthData = A.owner) =>
      code(tenancy.updateStaff({ ...input, idempotencyKey: idem(), ...patch }, { authData }));
    expect(await bad({ title: "captain" })).toBe("invalid_argument");
    expect(await bad({ name: "  " })).toBe("invalid_argument");
    expect(await bad({}, coach)).toBe("permission_denied");
    expect(await bad({}, B.owner)).toBe("not_found");
  });
});

// C1 (region edit) and C3 (branch staff + notes).
describe("region update", () => {
  let regionId: string;
  beforeAll(async () => {
    const root = (await tenancy.adminRegions({ authData: A.owner })).parents[0]!;
    regionId = (
      await tenancy.saveScopeNode(
        { idempotencyKey: idem(), type: "region", parentId: root.id, name: "Levant" },
        { authData: A.owner },
      )
    ).id;
  });

  it("renames and edits the commercial profile; the list shows country and currency", async () => {
    const row = await tenancy.updateRegion(
      {
        regionId,
        idempotencyKey: idem(),
        name: "Levant North",
        country: "JO",
        currency: "JOD",
        taxBps: 1600,
        timezone: "Asia/Amman",
      },
      { authData: A.owner },
    );
    expect(row).toMatchObject({
      country: "JO",
      currency: "JOD",
      taxBps: 1600,
      timezone: "Asia/Amman",
    });
    expect(row.node.name).toBe("Levant North");
    const listed = (await tenancy.adminRegions({ authData: A.owner })).regions.find(
      (r) => r.node.id === regionId,
    );
    expect(listed).toMatchObject({ country: "JO", currency: "JOD" });
  });

  it("refuses bad input, an empty change, a non-editor and an unknown region", async () => {
    const as = { authData: A.owner };
    const k = () => idem();
    expect(
      await code(tenancy.updateRegion({ regionId, idempotencyKey: k(), currency: "jod" }, as)),
    ).toBe("invalid_argument");
    expect(
      await code(tenancy.updateRegion({ regionId, idempotencyKey: k(), taxBps: 12000 }, as)),
    ).toBe("invalid_argument");
    expect(
      await code(
        tenancy.updateRegion({ regionId, idempotencyKey: k(), timezone: "Mars/Base" }, as),
      ),
    ).toBe("invalid_argument");
    expect(await code(tenancy.updateRegion({ regionId, idempotencyKey: k() }, as))).toBe(
      "invalid_argument",
    );
    const bm = authAs({ tenantID: A.tenantId, grants: [grant("branch_manager", A.rootPath)] });
    expect(
      await code(
        tenancy.updateRegion({ regionId, idempotencyKey: k(), name: "X" }, { authData: bm }),
      ),
    ).toBe("permission_denied");
    expect(
      await code(tenancy.updateRegion({ regionId: branchId, idempotencyKey: k(), name: "X" }, as)),
    ).toBe("not_found");
  });

  it("tenant B gets not_found for A's region", async () => {
    expect(
      await code(
        tenancy.updateRegion(
          { regionId, idempotencyKey: idem(), name: "Hijack" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });
});

describe("branch staff and notes", () => {
  let userId: string;
  beforeAll(async () => {
    userId = newPublicId("user");
    await identity.addMembership({
      userId,
      tenantId: A.tenantId,
      personas: [],
      requireVerified: false,
    });
    await tenancy.saveStaff(
      { userId, name: "Mona Manager", title: "Coach", email: "mona@example.test" },
      { authData: A.owner },
    );
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: userId, role: "branch_manager", scopeId: branchId },
      { authData: A.owner },
    );
  });

  it("lists the people granted at the branch; the owner above it is not listed", async () => {
    const r = await tenancy.branchStaff({ branchId }, { authData: A.owner });
    expect(r.staff.map((s) => s.name)).toEqual(["Mona Manager"]);
    expect(r.staff[0]).toMatchObject({ role: "branch_manager", email: "mona@example.test" });
  });

  it("saves notes (editors only), re-reads them, and a branch save keeps them", async () => {
    const saved = await tenancy.saveBranchNotes(
      { branchId, idempotencyKey: idem(), notes: " Gate code at the desk " },
      { authData: A.owner },
    );
    expect(saved.notes).toBe("Gate code at the desk");
    expect(saved.notesEditedAt).not.toBeNull();
    const s = await tenancy.adminStructure({ authData: A.owner });
    await tenancy.upsertBranch(
      {
        idempotencyKey: idem(),
        scopeId: branchId,
        organizationScopeId: s.organizations[0]!.organization.scopeId,
        regionId: s.regions[0]!.id,
        name: "Downtown",
        address: "Al Wasl Rd",
        city: "Dubai",
        sports: ["football"],
        capacity: 120,
        facilities: ["2 pitches"],
      },
      { authData: A.owner },
    );
    expect((await tenancy.branchStaff({ branchId }, { authData: A.owner })).notes).toBe(
      "Gate code at the desk",
    );
    const bm = authAs({ tenantID: A.tenantId, grants: [grant("branch_manager", A.rootPath)] });
    expect((await tenancy.branchStaff({ branchId }, { authData: bm })).notes).toBe(
      "Gate code at the desk",
    );
    expect(
      await code(
        tenancy.saveBranchNotes({ branchId, idempotencyKey: idem(), notes: "x" }, { authData: bm }),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        tenancy.saveBranchNotes(
          { branchId, idempotencyKey: idem(), notes: "x".repeat(4001) },
          { authData: A.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("tenant B gets not_found for A's branch (staff and notes)", async () => {
    expect(await code(tenancy.branchStaff({ branchId }, { authData: B.owner }))).toBe("not_found");
    expect(
      await code(
        tenancy.saveBranchNotes(
          { branchId, idempotencyKey: idem(), notes: "x" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });
});

describe("vetting gate on team coaches (row 2.56)", () => {
  it("refuses a coach safety hasn't cleared; clearing the credentials lets them on", async () => {
    const as = { authData: A.owner };
    const fresh = await tenancy.saveStaff(
      { userId: null, name: "Nadia New", title: "Coach", email: "nadia@example.test" },
      as,
    );
    const team = {
      teamId,
      branchScopeId: branchId,
      seasonId,
      name: "U10 Lions",
      sportKey: "football",
      ageGroup: "U10",
      level: "development",
      capacity: 18,
      coaches: [
        { staffId, role: "head_coach" as const },
        { staffId: fresh.staffId, role: "assistant" as const },
      ],
    };
    expect(await code(tenancy.upsertTeam({ idempotencyKey: idem(), ...team }, as))).toBe(
      "failed_precondition",
    );
    await clearStaff([fresh.staffId], as);
    const saved = await tenancy.upsertTeam({ idempotencyKey: idem(), ...team }, as);
    expect(saved.id).toBe(teamId);
  });

  it("the staff list carries credential status words only, for who may see the list", async () => {
    const as = { authData: A.owner };
    const fresh = await tenancy.saveStaff(
      { userId: null, name: "Sami Status", title: "Coach", email: "sami@example.test" },
      as,
    );
    const rowOf = async (authData: AuthData) =>
      (await tenancy.adminStaff({ authData })).staff.find((s) => s.staff.id === fresh.staffId);
    const words = (r?: { credentials?: { kind: string; status: string }[] }) =>
      Object.fromEntries((r?.credentials ?? []).map((c) => [c.kind, c.status]));
    expect(words(await rowOf(A.owner))).toEqual({
      background_check: "missing",
      licence: "missing",
      first_aid: "missing",
      safeguarding_training: "missing",
    });
    await clearStaff([fresh.staffId], as);
    const row = await rowOf(A.owner);
    expect(words(row)).toMatchObject({
      background_check: "valid",
      licence: "valid",
      first_aid: "valid",
      safeguarding_training: "missing",
    });
    // Nothing but kind + status per credential: no issuer, reference or date.
    for (const c of row?.credentials ?? [])
      expect(Object.keys(c).sort()).toEqual(["kind", "status"]);
    // A coach (no list permission) is refused; another academy never sees this academy's staff.
    expect(await code(tenancy.adminStaff({ authData: coach }))).toBe("permission_denied");
    expect(await rowOf(B.owner)).toBeUndefined();
  });
});

describe("applyOnboardingStructure (the wizard's Structure step in one call)", () => {
  const input = (s: Awaited<ReturnType<typeof tenancy.adminStructure>>) => ({
    organizationScopeId: s.organizations[0]!.organization.scopeId,
    regionId: s.regions[0]!.id,
    sports: ["football"],
    branches: [
      { scopeId: s.organizations[0]!.branches[0]?.branch.scopeId, name: "Main", city: "Dubai" },
      { name: "Second", city: "Abu Dhabi" },
    ],
    season: {
      name: "2026/27",
      startsOn: "2026-09-01",
      endsOn: "2027-06-30",
      ageCutoff: "2026-12-31",
    },
    teams: ["U8", "U10", "U12"].map((ageGroup) => ({
      name: `Football ${ageGroup}`,
      sportKey: "football",
      ageGroup,
      level: "development",
      capacity: 18,
    })),
  });

  it("refuses a branch without a city and creates nothing", async () => {
    const o = await academy("onbs-a");
    const as = { authData: o.owner };
    const before = await tenancy.adminStructure(as);
    const bad = input(before);
    bad.branches[1]!.city = " ";
    expect(
      await code(tenancy.applyOnboardingStructure({ idempotencyKey: idem(), ...bad }, as)),
    ).toBe("invalid_argument");
    const after = await tenancy.adminStructure(as);
    expect(after.organizations[0]!.branches).toHaveLength(before.organizations[0]!.branches.length);
    expect((await tenancy.adminTeams(as)).teams).toEqual([]);
  });

  it("creates branches, the season and the teams in one call; a replay and a re-run add nothing", async () => {
    const o = await academy("onbs-b");
    const as = { authData: o.owner };
    const body = input(await tenancy.adminStructure(as));
    const key = idem();
    const r = await tenancy.applyOnboardingStructure({ idempotencyKey: key, ...body }, as);
    expect(r).toMatchObject({ teamsCreated: 3, teamsSkipped: 0 });
    expect(r.branchScopeIds).toHaveLength(2);
    const s = await tenancy.adminStructure(as);
    expect(s.organizations[0]!.branches.map((b) => b.branch.city).sort()).toEqual([
      "Abu Dhabi",
      "Dubai",
    ]);
    expect((await tenancy.adminTeams(as)).teams).toHaveLength(3);
    // The same request again answers the same; a new request finds everything there.
    expect(await tenancy.applyOnboardingStructure({ idempotencyKey: key, ...body }, as)).toEqual(r);
    const again = await tenancy.applyOnboardingStructure(
      { idempotencyKey: idem(), ...input(await tenancy.adminStructure(as)) },
      as,
    );
    expect(again).toMatchObject({ teamsCreated: 0, teamsSkipped: 3, seasonId: r.seasonId });
    expect((await tenancy.adminTeams(as)).teams).toHaveLength(3);
  });
});

// Row 2.32: the commercial (billing) regions branches bill under.
describe("billing regions (currency / tax / locale)", () => {
  const input = (over: Record<string, unknown> = {}) => ({
    idempotencyKey: idem(),
    name: "Saudi Arabia",
    currency: "SAR",
    locale: "ar-SA",
    timezone: "Asia/Riyadh",
    taxBps: 1500,
    countries: ["SA"],
    ...over,
  });

  it("starts from the region derived from the academy; the first save keeps it and pins branches", async () => {
    const before = await tenancy.adminRegions({ authData: A.owner });
    const derived = before.billingRegions.find((r) =>
      r.branches.some((b) => b.scopeId === branchId),
    )!;
    expect(derived.saved).toBe(false);
    const board = await tenancy.saveBillingRegion(input(), { authData: A.owner });
    expect(board.billingRegions.map((r) => r.region.name)).toEqual(
      expect.arrayContaining(["Saudi Arabia", derived.region.name]),
    );
    expect(board.billingRegions.every((r) => r.saved)).toBe(true);
    // The branch still bills under the derived region — nothing moved silently.
    expect(
      board.billingRegions
        .find((r) => r.region.id === derived.region.id)!
        .branches.map((b) => b.scopeId),
    ).toContain(branchId);
  });

  it("edits currency, tax and locale, moves a branch in, and shows it on the branch row", async () => {
    const created = (await tenancy.adminRegions({ authData: A.owner })).billingRegions.find(
      (r) => r.region.name === "Saudi Arabia",
    )!;
    const board = await tenancy.saveBillingRegion(
      input({ id: created.region.id, taxBps: 1000, locale: "en-SA", branchIds: [branchId] }),
      { authData: A.owner },
    );
    const sa = board.billingRegions.find((r) => r.region.id === created.region.id)!;
    expect(sa.region).toMatchObject({ currency: "SAR", taxBps: 1000, locale: "en-SA" });
    expect(sa.branches.map((b) => b.scopeId)).toEqual([branchId]);
    const structure = await tenancy.adminStructure({ authData: A.owner });
    expect(structure.regions.find((r) => r.id === created.region.id)?.taxBps).toBe(1000);
    const row = structure.organizations
      .flatMap((o) => o.branches)
      .find((b) => b.branch.scopeId === branchId);
    expect(row?.region.id).toBe(created.region.id);
  });

  it("is idempotent, validates, and is for owners and admins only", async () => {
    const same = input({
      name: "Kuwait",
      currency: "KWD",
      locale: "ar-KW",
      timezone: "Asia/Kuwait",
      taxBps: 0,
      countries: ["KW"],
    });
    await tenancy.saveBillingRegion(same, { authData: A.owner });
    const again = await tenancy.saveBillingRegion(same, { authData: A.owner });
    expect(again.billingRegions.filter((r) => r.region.name === "Kuwait")).toHaveLength(1);
    expect(
      await code(tenancy.saveBillingRegion(input({ currency: "sar" }), { authData: A.owner })),
    ).toBe("invalid_argument");
    expect(
      await code(
        tenancy.saveBillingRegion(input({ timezone: "Mars/Base" }), { authData: A.owner }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(tenancy.saveBillingRegion(input({ name: "Kuwait" }), { authData: A.owner })),
    ).toBe("invalid_argument");
    expect(
      await code(
        tenancy.saveBillingRegion(input({ id: "reg_01m40yqb4ze8rv1jnnem3ga5hj", name: "Z" }), {
          authData: A.owner,
        }),
      ),
    ).toBe("not_found");
    expect(
      await code(
        tenancy.saveBillingRegion(
          input({ name: "Qatar", branchIds: ["scp_01m40yqb4ze8rv1jnnem3ga5hj"] }),
          { authData: A.owner },
        ),
      ),
    ).toBe("not_found");
    const bm = authAs({ tenantID: A.tenantId, grants: [grant("branch_manager", A.rootPath)] });
    expect(await code(tenancy.saveBillingRegion(input({ name: "Oman" }), { authData: bm }))).toBe(
      "permission_denied",
    );
  });

  it("another academy never sees or edits these regions", async () => {
    const other = await tenancy.adminRegions({ authData: B.owner });
    expect(other.billingRegions.map((r) => r.region.name)).not.toContain("Saudi Arabia");
    const mine = (await tenancy.adminRegions({ authData: A.owner })).billingRegions.find(
      (r) => r.region.name === "Saudi Arabia",
    )!;
    expect(
      await code(
        tenancy.saveBillingRegion(input({ id: mine.region.id, name: "Hijack" }), {
          authData: B.owner,
        }),
      ),
    ).toBe("not_found");
  });
});
