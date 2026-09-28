import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00");
const signedIn = async (email: string) => {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  await c.signIn({ email });
  return c;
};
const owner = () => signedIn("reem@elite.academy");
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : `unknown: ${String(e)}`),
  );
let n = 0;
const key = () => `k${++n}`;

describe("structure reads", () => {
  it("builds the org → branch → team tree with counts", async () => {
    const c = await owner();
    const s = await c.adminStructure();
    expect(s.organizations.map((o) => o.organization.name)).toEqual([
      "Elite Sport",
      "Elite Aquatics",
    ]);
    const sport = s.organizations[0]!;
    expect(sport.organization.isDefault).toBe(true);
    expect(sport.activeSeason?.id).toBe("sea_current");
    expect(sport.branches.map((b) => b.branch.name)).toEqual([
      "Downtown Sports Park",
      "Marina Aquatics Centre",
    ]);
    const downtown = sport.branches[0]!;
    expect(downtown.region.currency).toBe("AED");
    expect(downtown.teamCount).toBe(3);
    expect(downtown.teams.every((t) => t.team.seasonId === "sea_current")).toBe(true);
    expect(sport.teamCount).toBe(4);
    expect(sport.athleteCount).toBe((await c.adminAthletes()).length);
    const riyadh = s.organizations[1]!.branches[0]!;
    expect(riyadh.branch.city).toBe("Riyadh");
    expect(riyadh.region).toMatchObject({ currency: "SAR", countries: ["SA"] });
    expect(s.regions.map((r) => r.currency)).toEqual(["AED", "SAR"]);
    expect(s.canManage).toBe(true);
  });
  it("lists seasons with allowed transitions", async () => {
    const c = await owner();
    const { seasons } = await c.adminSeasons();
    const byId = Object.fromEntries(seasons.map((r) => [r.season.id, r]));
    expect(byId.sea_prev!.season.status).toBe("closed");
    expect(byId.sea_current!.season.status).toBe("active");
    expect(byId.sea_next!.season.status).toBe("upcoming");
    expect(byId.sea_current!.transitions).toEqual([{ to: "closed", blockedReason: null }]);
    // Another season is active in the same organization → activation is blocked, with the reason.
    expect(byId.sea_next!.transitions[0]!.blockedReason).toMatch(/still active/);
    // A different organization's season is not blocked by Elite Sport's.
    expect(byId.sea_aq_launch!.transitions[0]!.blockedReason).toBeNull();
    expect(byId.sea_current!.registration).toBe("open");
  });
  it("season detail carries windows, age rules with eligibility, teams and rollover targets", async () => {
    const c = await owner();
    const d = await c.adminSeason("sea_current");
    expect(d.windows.map((w) => w.state)).toContain("open");
    expect(d.windows.find((w) => w.id === "win_cur_tennis")?.scopeLabel).toBe(
      "Junior Tennis Group",
    );
    const u10 = d.ageRules.find((r) => r.ageGroup === "U10")!;
    expect(u10.athletes).toBe(14);
    expect(u10.eligible).toBe(14);
    expect(d.teams).toHaveLength(4);
    expect(d.rolloverTargets.map((t) => t.id)).toEqual(["sea_next"]);
    expect(await code(c.adminSeason("sea_nope"))).toBe("not_found");
  });
  it("lists registry sports against the overlay with enrollment counts", async () => {
    const c = await owner();
    const { sports } = await c.adminSports();
    const football = sports.find((s) => s.sportKey === "football")!;
    expect(football.enabled).toBe(true);
    expect(football.activeEnrollments).toBeGreaterThan(20);
    expect(football.disableBlockedReason).toMatch(/active enrollments/);
    const karate = sports.find((s) => s.sportKey === "karate")!;
    expect(karate).toMatchObject({
      enabled: false,
      activeEnrollments: 0,
      disableBlockedReason: null,
    });
    expect(sports.some((s) => s.sportKey === "generic")).toBe(false);
  });
});

describe("authorization", () => {
  it("families and coaches can't read the console structure", async () => {
    for (const email of ["sara@elite.academy", "omar@elite.academy"]) {
      const c = await signedIn(email);
      expect(await code(c.adminStructure())).toBe("permission_denied");
      expect(await code(c.adminSeasons())).toBe("permission_denied");
      expect(await code(c.adminSports())).toBe("permission_denied");
    }
  });
  it("front desk reads but may not write", async () => {
    const c = await signedIn("hessa@elite.academy");
    expect((await c.adminStructure()).canManage).toBe(false);
    expect((await c.adminSeasons()).canManage).toBe(false);
    const writes = [
      c.createSeason({
        idempotencyKey: key(),
        name: "2028/29",
        startsOn: "2028-09-01",
        endsOn: "2029-06-30",
        ageCutoff: "2028-12-31",
      }),
      c.updateSeasonStatus({ idempotencyKey: key(), seasonId: "sea_current", status: "closed" }),
      c.upsertRegistrationWindow({
        idempotencyKey: key(),
        seasonId: "sea_next",
        name: "X",
        opensAt: "2027-05-01T00:00:00Z",
        closesAt: "2027-06-01T00:00:00Z",
        capacity: 5,
        scope: { kind: "season" },
      }),
      c.upsertAgeRule({
        idempotencyKey: key(),
        seasonId: "sea_next",
        ageGroup: "U9",
        minAge: 7,
        maxAge: 8,
      }),
      c.rolloverSeason({
        idempotencyKey: key(),
        fromSeasonId: "sea_current",
        toSeasonId: "sea_next",
      }),
      c.setSportEnabled({ idempotencyKey: key(), sportKey: "karate", enabled: true }),
      c.setSportTerminology({
        idempotencyKey: key(),
        sportKey: "football",
        terminology: { event: "Fixture" },
      }),
      c.upsertBranch({
        idempotencyKey: key(),
        organizationScopeId: "scp_org_sport",
        regionId: "reg_uae",
        name: "New",
        address: "",
        city: "Dubai",
        sports: ["tennis"],
        capacity: null,
        facilities: [],
      }),
    ];
    for (const w of writes) expect(await code(w)).toBe("permission_denied");
  });
});

describe("season transitions", () => {
  it("walks the machine and enforces one active season per organization", async () => {
    const c = await owner();
    expect(
      await code(
        c.updateSeasonStatus({ idempotencyKey: key(), seasonId: "sea_next", status: "active" }),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        c.updateSeasonStatus({ idempotencyKey: key(), seasonId: "sea_next", status: "closed" }),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        c.updateSeasonStatus({ idempotencyKey: key(), seasonId: "sea_prev", status: "active" }),
      ),
    ).toBe("failed_precondition");
    const closed = await c.updateSeasonStatus({
      idempotencyKey: key(),
      seasonId: "sea_current",
      status: "closed",
    });
    expect(closed.status).toBe("closed");
    expect(
      c.world.teams
        .filter((t) => t.seasonId === "sea_current")
        .every((t) => t.status === "archived"),
    ).toBe(true);
    expect(
      (
        await c.updateSeasonStatus({
          idempotencyKey: key(),
          seasonId: "sea_next",
          status: "active",
        })
      ).status,
    ).toBe("active");
    expect(
      (
        await c.updateSeasonStatus({
          idempotencyKey: key(),
          seasonId: "sea_prev",
          status: "archived",
        })
      ).status,
    ).toBe("archived");
    expect(
      await code(
        c.updateSeasonStatus({ idempotencyKey: key(), seasonId: "sea_prev", status: "closed" }),
      ),
    ).toBe("failed_precondition");
  });
  it("replays an idempotent transition instead of failing the second time", async () => {
    const c = await owner();
    const k = key();
    const a = await c.updateSeasonStatus({
      idempotencyKey: k,
      seasonId: "sea_current",
      status: "closed",
    });
    const b = await c.updateSeasonStatus({
      idempotencyKey: k,
      seasonId: "sea_current",
      status: "closed",
    });
    expect(b).toEqual(a);
    expect(
      await code(
        c.updateSeasonStatus({ idempotencyKey: key(), seasonId: "sea_current", status: "closed" }),
      ),
    ).toBe("failed_precondition");
  });
  it("creates upcoming seasons in the default organization and rejects overlaps", async () => {
    const c = await owner();
    const s = await c.createSeason({
      idempotencyKey: key(),
      name: "2028/29",
      startsOn: "2028-09-01",
      endsOn: "2029-06-30",
      ageCutoff: "2028-12-31",
    });
    expect(s).toMatchObject({ status: "upcoming", organizationScopeId: "scp_org_sport" });
    expect(
      await code(
        c.createSeason({
          idempotencyKey: key(),
          name: "Overlap",
          startsOn: "2027-01-01",
          endsOn: "2027-12-31",
          ageCutoff: "2027-12-31",
        }),
      ),
    ).toBe("invalid_argument");
  });
});

describe("registration windows & age rules", () => {
  it("creates and edits a window, keeping the season span in sync", async () => {
    const c = await owner();
    const w = await c.upsertRegistrationWindow({
      idempotencyKey: key(),
      seasonId: "sea_next",
      name: "Sibling priority",
      opensAt: "2027-04-01T00:00:00.000Z",
      closesAt: "2027-04-30T00:00:00.000Z",
      capacity: 20,
      scope: { kind: "programme", sportKey: "football" },
    });
    expect(w.id.startsWith("win_")).toBe(true);
    expect(c.world.seasons.find((s) => s.id === "sea_next")!.registrationOpensAt).toBe(
      "2027-04-01T00:00:00.000Z",
    );
    const edited = await c.upsertRegistrationWindow({
      idempotencyKey: key(),
      seasonId: "sea_next",
      windowId: w.id,
      name: "Sibling priority",
      opensAt: w.opensAt,
      closesAt: w.closesAt,
      capacity: 25,
      scope: w.scope,
    });
    expect(edited).toMatchObject({ id: w.id, capacity: 25 });
  });
  it("rejects invalid windows and changes to closed seasons", async () => {
    const c = await owner();
    const base = {
      seasonId: "sea_next" as const,
      name: "Bad",
      scope: { kind: "season" as const },
      capacity: 10,
    };
    expect(
      await code(
        c.upsertRegistrationWindow({
          ...base,
          idempotencyKey: key(),
          opensAt: "2027-05-01T00:00:00Z",
          closesAt: "2027-04-01T00:00:00Z",
        }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        c.upsertRegistrationWindow({
          ...base,
          idempotencyKey: key(),
          opensAt: "2027-05-01T00:00:00Z",
          closesAt: "2027-06-01T00:00:00Z",
          scope: { kind: "team", teamId: "tea_u10" },
        }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        c.upsertRegistrationWindow({
          ...base,
          idempotencyKey: key(),
          opensAt: "2027-05-01T00:00:00Z",
          closesAt: "2027-06-01T00:00:00Z",
          scope: { kind: "programme", sportKey: "karate" },
        }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        c.upsertRegistrationWindow({
          ...base,
          idempotencyKey: key(),
          seasonId: "sea_prev",
          opensAt: "2025-08-01T00:00:00Z",
          closesAt: "2025-09-01T00:00:00Z",
        }),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        c.upsertRegistrationWindow({
          ...base,
          idempotencyKey: key(),
          windowId: "win_cur_swim",
          opensAt: "2026-09-01T00:00:00Z",
          closesAt: "2026-10-15T00:00:00Z",
          capacity: 5,
        }),
      ),
    ).toBe("not_found");
    // Capacity below registrations already taken.
    expect(
      await code(
        c.upsertRegistrationWindow({
          ...base,
          idempotencyKey: key(),
          seasonId: "sea_current",
          windowId: "win_cur_swim",
          opensAt: "2026-09-01T00:00:00Z",
          closesAt: "2026-10-15T00:00:00Z",
          capacity: 5,
        }),
      ),
    ).toBe("invalid_argument");
  });
  it("upserts age rules with the season cut-off by default", async () => {
    const c = await owner();
    const r = await c.upsertAgeRule({
      idempotencyKey: key(),
      seasonId: "sea_next",
      ageGroup: "u9",
      minAge: 7,
      maxAge: 8,
    });
    expect(r).toMatchObject({ ageGroup: "U9", cutoff: "2027-12-31" });
    expect(
      await code(
        c.upsertAgeRule({
          idempotencyKey: key(),
          seasonId: "sea_next",
          ageGroup: "U9",
          minAge: 7,
          maxAge: 8,
        }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        c.upsertAgeRule({
          idempotencyKey: key(),
          seasonId: "sea_next",
          ageGroup: "U14",
          minAge: 12,
          maxAge: 14,
        }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        c.upsertAgeRule({
          idempotencyKey: key(),
          seasonId: "sea_prev",
          ageGroup: "U14",
          minAge: 12,
          maxAge: 13,
        }),
      ),
    ).toBe("failed_precondition");
    const edited = await c.upsertAgeRule({
      idempotencyKey: key(),
      seasonId: "sea_next",
      ruleId: r.id,
      ageGroup: "U9",
      minAge: 6,
      maxAge: 8,
    });
    expect(edited).toMatchObject({ id: r.id, minAge: 6 });
  });
});

describe("rollover", () => {
  it("previews U10 → U11 keeping sport, level, branch and capacity", async () => {
    const c = await owner();
    const p = await c.adminRolloverPreview({ fromSeasonId: "sea_current", toSeasonId: "sea_next" });
    expect(p.items.map((i) => `${i.sourceName} → ${i.name} (${i.ageGroup})`)).toEqual([
      "U10 Boys → U11 Boys (U11)",
      "U12 Girls → U13 Girls (U13)",
      "Advanced Swim Squad → Advanced Swim Squad (U17)",
      "Junior Tennis Group → Junior Tennis Group (U13)",
    ]);
    const u10 = p.items[0]!;
    expect(u10).toMatchObject({
      action: "create",
      sportKey: "football",
      level: "development",
      capacity: 16,
      branchName: "Downtown Sports Park",
      athletes: 14,
    });
    expect(
      await code(c.adminRolloverPreview({ fromSeasonId: "sea_current", toSeasonId: "sea_prev" })),
    ).toBe("failed_precondition");
  });
  it("creates next-season teams, then a second plan skips them", async () => {
    const c = await owner();
    const res = await c.rolloverSeason({
      idempotencyKey: key(),
      fromSeasonId: "sea_current",
      toSeasonId: "sea_next",
    });
    expect(res.created.map((t) => t.name)).toEqual([
      "U11 Boys",
      "U13 Girls",
      "Advanced Swim Squad",
      "Junior Tennis Group",
    ]);
    expect(
      res.created.every(
        (t) =>
          t.seasonId === "sea_next" &&
          t.status === "active" &&
          t.scopePath.startsWith("elite.sport."),
      ),
    ).toBe(true);
    expect(new Set(res.created.map((t) => t.scopePath)).size).toBe(4);
    // Current-season views are untouched: the Teams page still shows this season.
    expect((await c.adminTeams()).every((r) => r.team.seasonId === "sea_current")).toBe(true);
    const again = await c.adminRolloverPreview({
      fromSeasonId: "sea_current",
      toSeasonId: "sea_next",
    });
    expect(again.items.every((i) => i.action === "skip" && i.reason === "Already in 2027/28")).toBe(
      true,
    );
    const second = await c.rolloverSeason({
      idempotencyKey: key(),
      fromSeasonId: "sea_current",
      toSeasonId: "sea_next",
    });
    expect(second.created).toHaveLength(0);
    expect((await c.adminSeason("sea_next")).teams).toHaveLength(4);
  });
  it("replays the same idempotency key without creating twice, and rolls a subset", async () => {
    const c = await owner();
    const k = key();
    const a = await c.rolloverSeason({
      idempotencyKey: k,
      fromSeasonId: "sea_current",
      toSeasonId: "sea_next",
      teamIds: ["tea_u10"],
    });
    const b = await c.rolloverSeason({
      idempotencyKey: k,
      fromSeasonId: "sea_current",
      toSeasonId: "sea_next",
      teamIds: ["tea_u10"],
    });
    expect(a.created.map((t) => t.name)).toEqual(["U11 Boys"]);
    expect(b).toEqual(a);
    expect(c.world.teams.filter((t) => t.seasonId === "sea_next")).toHaveLength(1);
    expect(
      await code(
        c.rolloverSeason({
          idempotencyKey: key(),
          fromSeasonId: "sea_current",
          toSeasonId: "sea_next",
          teamIds: ["tea_p_u9"],
        }),
      ),
    ).toBe("invalid_argument");
  });
});

describe("sport overlay", () => {
  it("won't disable a sport with active enrollments", async () => {
    const c = await owner();
    expect(
      await code(
        c.setSportEnabled({ idempotencyKey: key(), sportKey: "football", enabled: false }),
      ),
    ).toBe("failed_precondition");
    expect(c.world.tenant.sports.find((s) => s.sportKey === "football")?.enabled).toBe(true);
  });
  it("enables and disables an unused sport", async () => {
    const c = await owner();
    expect(
      await c.setSportEnabled({ idempotencyKey: key(), sportKey: "karate", enabled: true }),
    ).toEqual({ sportKey: "karate", enabled: true });
    expect((await c.adminSports()).sports.find((s) => s.sportKey === "karate")?.enabled).toBe(true);
    expect(
      (await c.setSportEnabled({ idempotencyKey: key(), sportKey: "karate", enabled: false }))
        .enabled,
    ).toBe(false);
    expect(
      await code(c.setSportEnabled({ idempotencyKey: key(), sportKey: "generic", enabled: true })),
    ).toBe("invalid_argument");
  });
  it("overrides terminology and flows through to tenantContext", async () => {
    const c = await owner();
    const row = await c.setSportTerminology({
      idempotencyKey: key(),
      sportKey: "football",
      terminology: { event: " Fixture ", venue: "Pitch" },
    });
    expect(row).toEqual({ sportKey: "football", enabled: true, terminology: { event: "Fixture" } });
    const ctx = await c.tenantContext();
    expect(ctx.tenant.sports.find((s) => s.sportKey === "football")?.terminology).toEqual({
      event: "Fixture",
    });
    expect(
      (await c.adminSports()).sports.find((s) => s.sportKey === "football")?.terminology.event,
    ).toBe("Fixture");
    expect(
      await code(
        c.setSportTerminology({
          idempotencyKey: key(),
          sportKey: "football",
          terminology: { event: "" },
        }),
      ),
    ).toBe("invalid_argument");
    const cleared = await c.setSportTerminology({
      idempotencyKey: key(),
      sportKey: "football",
      terminology: {},
    });
    expect(cleared.terminology).toBeUndefined();
  });
});

describe("branches", () => {
  it("creates a branch under an organization with a scope node", async () => {
    const c = await owner();
    const b = await c.upsertBranch({
      idempotencyKey: key(),
      organizationScopeId: "scp_org_aquatics",
      regionId: "reg_ksa",
      name: "Jeddah Corniche Pool",
      address: "Corniche Rd",
      city: "Jeddah",
      sports: ["swimming"],
      capacity: 50,
      facilities: ["25m pool", " "],
    });
    expect(b.facilities).toEqual(["25m pool"]);
    expect(c.world.scopes.find((s) => s.id === b.scopeId)?.path).toBe(
      "elite.aquatics.jeddah_corniche_pool",
    );
    const aq = (await c.adminStructure()).organizations.find(
      (o) => o.organization.scopeId === "scp_org_aquatics",
    )!;
    expect(aq.branchCount).toBe(2);
  });
  it("edits a branch and guards its teams", async () => {
    const c = await owner();
    const downtown = c.world.branches.find((b) => b.scopeId === "scp_downtown")!;
    const base = { ...downtown, idempotencyKey: "" };
    const edited = await c.upsertBranch({
      ...base,
      idempotencyKey: key(),
      facilities: [...downtown.facilities, "Café"],
    });
    expect(edited.facilities).toContain("Café");
    expect(
      await code(c.upsertBranch({ ...base, idempotencyKey: key(), sports: ["football"] })),
    ).toBe("failed_precondition");
    expect(await code(c.upsertBranch({ ...base, idempotencyKey: key(), capacity: 5 }))).toBe(
      "failed_precondition",
    );
    expect(
      await code(
        c.upsertBranch({ ...base, idempotencyKey: key(), organizationScopeId: "scp_org_aquatics" }),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(c.upsertBranch({ ...base, idempotencyKey: key(), regionId: "reg_nope" })),
    ).toBe("invalid_argument");
    expect(
      await code(
        c.upsertBranch({ ...base, idempotencyKey: key(), name: "Marina Aquatics Centre" }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(c.upsertBranch({ ...base, idempotencyKey: key(), scopeId: "scp_nope" })),
    ).toBe("not_found");
  });
});
