import { describe, expect, it } from "vitest";

import {
  ageGroupFor,
  BUSINESS_TYPES,
  businessTypeTerms,
  roleAllowedFor,
  canTransitionSeason,
  checkRollover,
  checkSeasonTransition,
  checkSportDisable,
  defaultAgeRule,
  defaultOrganization,
  isEligible,
  isSportEnabled,
  normalizeTerminologyOverrides,
  parseAgeGroup,
  planRollover,
  REGISTRY_SPORTS,
  registrationOpen,
  rolloverTeamMap,
  registrationSpan,
  registrationState,
  scopeLabel,
  scopeLabelsFor,
  SEASON_TRANSITIONS,
  shiftAgeGroupLabel,
  terminology,
  validateAgeRule,
  validateBillingRegion,
  validateBranch,
  validateRegistrationWindow,
  validateSeason,
  validateTerminologyOverrides,
  type Season,
  type SeasonStatus,
  type Team,
} from "../index";

const ORG = "scp_org_sport" as const;
const season = (over: Partial<Season> = {}): Season => ({
  id: "sea_a",
  organizationScopeId: ORG,
  name: "2026/27",
  status: "upcoming",
  startsOn: "2026-09-01",
  endsOn: "2027-06-30",
  ageCutoff: "2026-01-01",
  registrationOpensAt: null,
  registrationClosesAt: null,
  ...over,
});

describe("season status machine", () => {
  const ALL: SeasonStatus[] = ["upcoming", "active", "closed", "archived"];
  it("allows exactly UPCOMING → ACTIVE → CLOSED → ARCHIVED", () => {
    const allowed = ALL.flatMap((f) =>
      ALL.filter((t) => canTransitionSeason(f, t)).map((t) => `${f}>${t}`),
    );
    expect(allowed).toEqual(["upcoming>active", "active>closed", "closed>archived"]);
    expect(SEASON_TRANSITIONS.archived).toEqual([]);
  });
  it("rejects skips, reversals and self-transitions with a reason", () => {
    const s = season({ status: "upcoming" });
    expect(checkSeasonTransition(s, "closed", [s])).toMatch(/can't move/);
    expect(checkSeasonTransition(season({ status: "closed" }), "active", [])).toMatch(/can't move/);
    expect(checkSeasonTransition(season({ status: "active" }), "active", [])).toMatch(/can't move/);
    expect(checkSeasonTransition(season({ status: "archived" }), "closed", [])).toMatch(
      /can't move/,
    );
  });
  it("only one ACTIVE season per organization", () => {
    const current = season({ id: "sea_cur", name: "2025/26", status: "active" });
    const next = season({ id: "sea_next" });
    expect(checkSeasonTransition(next, "active", [current, next])).toMatch(
      /2025\/26 is still active/,
    );
    // Closing the current one first unblocks it.
    expect(
      checkSeasonTransition(next, "active", [{ ...current, status: "closed" }, next]),
    ).toBeNull();
    // Another organization's active season doesn't count.
    const aquatics = { ...current, organizationScopeId: "scp_org_aquatics" as const };
    expect(checkSeasonTransition(next, "active", [aquatics, next])).toBeNull();
  });
  it("valid transitions pass", () => {
    expect(checkSeasonTransition(season({ status: "active" }), "closed", [])).toBeNull();
    expect(checkSeasonTransition(season({ status: "closed" }), "archived", [])).toBeNull();
  });
});

describe("season drafts", () => {
  const draft = {
    organizationScopeId: ORG,
    name: "2027/28",
    startsOn: "2027-09-01",
    endsOn: "2028-06-30",
    ageCutoff: "2027-01-01",
  } as const;
  it("accepts a clean season", () => {
    expect(validateSeason(draft, [season()])).toBeNull();
  });
  it("rejects bad dates, overlaps and duplicate names", () => {
    expect(validateSeason({ ...draft, name: " " }, [])).toMatch(/name/);
    expect(validateSeason({ ...draft, endsOn: "2027-08-01" }, [])).toMatch(/end after/);
    expect(validateSeason({ ...draft, startsOn: "2027-13-40" }, [])).toMatch(/not a date/);
    expect(validateSeason({ ...draft, startsOn: "2027-06-01" }, [season()])).toMatch(/Overlaps/);
    expect(
      validateSeason({ ...draft, name: "2026/27" }, [
        season({ startsOn: "2020-09-01", endsOn: "2021-06-30" }),
      ]),
    ).toMatch(/already exists/);
  });
  it("archived seasons and other organizations don't clash", () => {
    expect(
      validateSeason({ ...draft, startsOn: "2027-06-01" }, [season({ status: "archived" })]),
    ).toBeNull();
    expect(
      validateSeason({ ...draft, organizationScopeId: "scp_other", startsOn: "2027-06-01" }, [
        season(),
      ]),
    ).toBeNull();
  });
});

describe("registration windows", () => {
  const w = {
    opensAt: "2026-08-01T00:00:00Z",
    closesAt: "2026-09-15T00:00:00Z",
    capacity: 10,
    registered: 3,
  };
  it("is scheduled, open, full, then closed", () => {
    expect(registrationState(w, new Date("2026-07-31T23:59:00Z"))).toBe("scheduled");
    expect(registrationState(w, new Date("2026-08-01T00:00:00Z"))).toBe("open");
    expect(registrationOpen(w, new Date("2026-09-01T00:00:00Z"))).toBe(true);
    expect(registrationState({ ...w, registered: 10 }, new Date("2026-09-01T00:00:00Z"))).toBe(
      "full",
    );
    expect(registrationOpen({ ...w, registered: 10 }, new Date("2026-09-01T00:00:00Z"))).toBe(
      false,
    );
    expect(registrationState(w, new Date("2026-09-15T00:00:00Z"))).toBe("closed");
  });
  it("uncapped windows never fill", () => {
    expect(
      registrationOpen({ ...w, capacity: null, registered: 999 }, new Date("2026-09-01T00:00:00Z")),
    ).toBe(true);
  });
  it("validates dates, capacity and season state", () => {
    const draft = {
      name: "Early bird",
      opensAt: w.opensAt,
      closesAt: w.closesAt,
      capacity: 10,
      scope: { kind: "season" as const },
    };
    expect(validateRegistrationWindow(draft, season())).toBeNull();
    expect(validateRegistrationWindow({ ...draft, closesAt: w.opensAt }, season())).toMatch(
      /close after/,
    );
    expect(
      validateRegistrationWindow({ ...draft, closesAt: "2027-08-01T00:00:00Z" }, season()),
    ).toMatch(/end of/);
    expect(validateRegistrationWindow({ ...draft, capacity: 0 }, season())).toMatch(/Capacity/);
    expect(validateRegistrationWindow({ ...draft, capacity: 2.5 }, season())).toMatch(/Capacity/);
    expect(validateRegistrationWindow({ ...draft, capacity: 2, registered: 5 }, season())).toMatch(
      /below/,
    );
    expect(validateRegistrationWindow({ ...draft, name: "" }, season())).toMatch(/name/);
    expect(validateRegistrationWindow(draft, season({ status: "closed" }))).toMatch(/closed/);
  });
  it("summarizes the span", () => {
    expect(registrationSpan([])).toEqual({ opensAt: null, closesAt: null });
    expect(
      registrationSpan([w, { opensAt: "2026-07-01T00:00:00Z", closesAt: "2026-08-01T00:00:00Z" }]),
    ).toEqual({
      opensAt: "2026-07-01T00:00:00Z",
      closesAt: "2026-09-15T00:00:00Z",
    });
  });
});

describe("age groups & eligibility", () => {
  it("plays under N on the cut-off date", () => {
    // 9 on 1 Jan 2026 (birthday later in the year) → U10.
    expect(ageGroupFor("2016-04-14", "2026-01-01")).toBe("U10");
    // Born on the cut-off → turns 10 that day → U11.
    expect(ageGroupFor("2016-01-01", "2026-01-01")).toBe("U11");
    expect(ageGroupFor("2015-12-31", "2026-01-01")).toBe("U11");
  });
  it("parses and shifts age groups", () => {
    expect(parseAgeGroup("U10")).toBe(10);
    expect(parseAgeGroup("u8")).toBe(8);
    expect(parseAgeGroup("Open")).toBeNull();
    expect(shiftAgeGroupLabel("U10 Boys", 1)).toBe("U11 Boys");
    expect(shiftAgeGroupLabel("Advanced Swim Squad", 1)).toBe("Advanced Swim Squad");
  });
  it("applies min/max inclusively on the rule's cut-off", () => {
    const rule = defaultAgeRule("U10", "2026-01-01")!;
    expect(rule).toEqual({ ageGroup: "U10", cutoff: "2026-01-01", minAge: 8, maxAge: 9 });
    expect(isEligible("2016-04-14", rule)).toBe(true); // 9
    expect(isEligible("2017-06-01", rule)).toBe(true); // 8
    expect(isEligible("2018-06-01", rule)).toBe(false); // 7 — too young
    expect(isEligible("2016-01-01", rule)).toBe(false); // 10 on the cut-off — too old
    expect(isEligible("2019-01-01", { ...rule, minAge: null })).toBe(true);
    expect(defaultAgeRule("Open", "2026-01-01")).toBeNull();
  });
  it("validates age rules", () => {
    const ok = { ageGroup: "U12", cutoff: "2026-01-01", minAge: 10, maxAge: 11 };
    expect(validateAgeRule(ok, [])).toBeNull();
    expect(validateAgeRule({ ...ok, maxAge: 12 }, [])).toMatch(/under 12/);
    expect(validateAgeRule({ ...ok, minAge: 12, maxAge: 11 }, [])).toMatch(/above the maximum/);
    expect(validateAgeRule({ ...ok, cutoff: "Jan 1" }, [])).toMatch(/cut-off/);
    expect(validateAgeRule({ ...ok, maxAge: 1.5 }, [])).toMatch(/whole number/);
    expect(validateAgeRule(ok, [{ id: "agr_x", ageGroup: "u12" }])).toMatch(/already has a rule/);
    expect(validateAgeRule({ ...ok, id: "agr_x" }, [{ id: "agr_x", ageGroup: "U12" }])).toBeNull();
  });
});

describe("rollover", () => {
  const from = season({
    id: "sea_cur",
    name: "2025/26",
    status: "active",
    startsOn: "2025-09-01",
    endsOn: "2026-06-30",
  });
  const to = season({ id: "sea_next", name: "2026/27" });
  const t = (id: string, name: string, ageGroup: string, over: Partial<Team> = {}): Team => ({
    id: id as Team["id"],
    scopeId: `scp_${id}` as Team["scopeId"],
    scopePath: `elite.sport.downtown.${id}`,
    branchScopeId: "scp_downtown",
    seasonId: "sea_cur",
    name,
    sportKey: "football",
    ageGroup,
    level: "development",
    capacity: 16,
    status: "active",
    ...over,
  });
  const teams = [
    t("tea_u10", "U10 Boys", "U10"),
    t("tea_swim", "Advanced Swim Squad", "U16", {
      sportKey: "swimming",
      branchScopeId: "scp_marina",
      level: "advanced",
      capacity: 12,
    }),
    t("tea_u19", "U19 Elite", "U19", { level: "elite" }),
    t("tea_open", "Adults Open", "Open"),
    t("tea_other", "U8 Minis", "U8", { seasonId: "sea_prev" }),
  ];
  it("moves every under-N group up a year, keeping sport, level, branch and capacity", () => {
    const plan = planRollover(teams, from, to);
    const byId = Object.fromEntries(plan.map((p) => [p.sourceTeamId, p]));
    expect(plan).toHaveLength(4); // other seasons' teams are ignored
    expect(byId.tea_u10).toMatchObject({
      action: "create",
      name: "U11 Boys",
      ageGroup: "U11",
      sportKey: "football",
      level: "development",
      branchScopeId: "scp_downtown",
      capacity: 16,
    });
    expect(byId.tea_swim).toMatchObject({
      action: "create",
      name: "Advanced Swim Squad",
      ageGroup: "U17",
      level: "advanced",
      capacity: 12,
      branchScopeId: "scp_marina",
    });
    expect(byId.tea_open).toMatchObject({
      action: "create",
      name: "Adults Open",
      ageGroup: "Open",
    });
  });
  it("ages out the oldest group and skips teams the target already has", () => {
    const plan = planRollover(teams, from, to, [
      { name: "U11 Boys", sportKey: "football", branchScopeId: "scp_downtown" },
    ]);
    expect(plan.find((p) => p.sourceTeamId === "tea_u19")).toMatchObject({
      action: "skip",
      reason: "Ages out after U19",
    });
    expect(plan.find((p) => p.sourceTeamId === "tea_u10")).toMatchObject({
      action: "skip",
      reason: "Already in 2026/27",
    });
  });
  it("shifts by the season gap and refuses a backwards plan", () => {
    const twoOn = season({
      id: "sea_2",
      name: "2027/28",
      startsOn: "2027-09-01",
      endsOn: "2028-06-30",
    });
    expect(planRollover(teams, from, twoOn)[0]!.name).toBe("U12 Boys");
    expect(() => planRollover(teams, to, from)).toThrow(RangeError);
  });
  it("checks the seasons involved", () => {
    expect(checkRollover(from, to)).toBeNull();
    expect(checkRollover(from, from)).toMatch(/different season/);
    expect(checkRollover(from, { ...to, status: "active" })).toMatch(/upcoming/);
    expect(checkRollover(from, { ...to, organizationScopeId: "scp_other" })).toMatch(
      /different organizations/,
    );
    expect(checkRollover(to, { ...from, status: "upcoming" })).toMatch(/later year/);
  });
  it("maps each source team to its created or existing target team", () => {
    const plan = planRollover(teams, from, to, [
      { name: "U11 Boys", sportKey: "football", branchScopeId: "scp_downtown" },
    ]);
    const target = [
      { id: "tea_u11_old", name: "u11 boys", sportKey: "football", branchScopeId: "scp_downtown" },
      {
        id: "tea_swim2",
        name: "Advanced Swim Squad",
        sportKey: "swimming",
        branchScopeId: "scp_marina",
      },
      // same name, other branch: not a match
      { id: "tea_x", name: "Adults Open", sportKey: "football", branchScopeId: "scp_marina" },
    ];
    expect(rolloverTeamMap(plan, target)).toEqual([
      { fromTeamId: "tea_u10", toTeamId: "tea_u11_old" },
      { fromTeamId: "tea_swim", toTeamId: "tea_swim2" },
    ]);
    expect(rolloverTeamMap(plan, [])).toEqual([]);
  });
});

describe("tenant sport overlay", () => {
  const overlay = [
    { sportKey: "football" as const, enabled: true },
    { sportKey: "tennis" as const, enabled: false },
  ];
  it("lists every coded sport but the generic fallback", () => {
    expect(REGISTRY_SPORTS).not.toContain("generic");
    expect(REGISTRY_SPORTS).toContain("karate");
  });
  it("a missing overlay row means disabled", () => {
    expect(isSportEnabled("football", overlay)).toBe(true);
    expect(isSportEnabled("tennis", overlay)).toBe(false);
    expect(isSportEnabled("karate", overlay)).toBe(false);
  });
  it("blocks disabling a sport with active enrollments", () => {
    expect(checkSportDisable("football", 3)).toMatch(/3 active enrollments/);
    expect(checkSportDisable("football", 1)).toMatch(/1 active enrollment —/);
    expect(checkSportDisable("karate", 0)).toBeNull();
  });
  it("validates and normalizes terminology overrides", () => {
    expect(validateTerminologyOverrides({ event: "Fixture" })).toBeNull();
    expect(validateTerminologyOverrides({ kickoff: "Start" })).toMatch(/not a term/);
    expect(validateTerminologyOverrides({ event: "  " })).toMatch(/empty/);
    expect(validateTerminologyOverrides({ event: "x".repeat(33) })).toMatch(/longer/);
    expect(
      normalizeTerminologyOverrides("football", { event: " Fixture ", venue: "Pitch" }),
    ).toEqual({ event: "Fixture" });
    expect(
      terminology("football", [
        { sportKey: "football", enabled: true, terminology: { event: "Fixture" } },
      ]).event,
    ).toBe("Fixture");
  });
});

describe("structure", () => {
  const ctx = {
    organizations: [{ scopeId: "scp_org_sport" as const }],
    regions: [{ id: "reg_uae" as const }],
    branches: [
      {
        scopeId: "scp_downtown" as const,
        name: "Downtown Sports Park",
        organizationScopeId: "scp_org_sport" as const,
      },
    ],
  };
  const draft = {
    organizationScopeId: "scp_org_sport" as const,
    regionId: "reg_uae" as const,
    name: "Jumeirah Courts",
    address: "Jumeirah Beach Rd",
    city: "Dubai",
    sports: ["tennis"] as const,
    capacity: 60,
    facilities: ["4 hard courts"],
  };
  it("accepts a valid branch and its own name on edit", () => {
    expect(validateBranch(draft, ctx)).toBeNull();
    expect(
      validateBranch({ ...draft, scopeId: "scp_downtown", name: "Downtown Sports Park" }, ctx),
    ).toBeNull();
  });
  it("rejects bad branches", () => {
    expect(validateBranch({ ...draft, name: "" }, ctx)).toMatch(/name/);
    expect(validateBranch({ ...draft, city: "" }, ctx)).toMatch(/city/);
    expect(validateBranch({ ...draft, regionId: "reg_x" }, ctx)).toMatch(/region/);
    expect(validateBranch({ ...draft, organizationScopeId: "scp_x" }, ctx)).toMatch(/organization/);
    expect(validateBranch({ ...draft, sports: [] }, ctx)).toMatch(/at least one/);
    expect(validateBranch({ ...draft, sports: ["generic"] }, ctx)).toMatch(/registry sport/);
    expect(validateBranch({ ...draft, sports: ["tennis", "tennis"] }, ctx)).toMatch(/once/);
    expect(validateBranch({ ...draft, capacity: 0 }, ctx)).toMatch(/Capacity/);
    expect(validateBranch({ ...draft, facilities: [" "] }, ctx)).toMatch(/blank/);
    expect(validateBranch({ ...draft, name: "downtown sports park" }, ctx)).toMatch(
      /already exists/,
    );
  });
  it("finds the default organization and makes ltree labels", () => {
    expect(
      defaultOrganization([
        { isDefault: false, n: 1 },
        { isDefault: true, n: 2 },
      ])?.n,
    ).toBe(2);
    expect(scopeLabel("Riyadh Aquatics Club")).toBe("riyadh_aquatics_club");
    expect(scopeLabel("!!!")).toBe("node");
  });
  it("business types carry terminology, features and roles as data", () => {
    for (const cfg of Object.values(BUSINESS_TYPES)) {
      for (const v of Object.values(cfg.terminology)) expect(v).toBeTruthy();
      expect(cfg.defaultRoles).toContain("owner");
      expect(cfg.features).not.toContain("ai");
      expect(cfg.features).not.toContain("facilities");
    }
    expect(BUSINESS_TYPES.gym.terminology.branch).toBe("Location");
    expect(BUSINESS_TYPES.academy.terminology.branch).toBe("Branch");
  });
  it("every business type's wording reaches the scope labels; owner labels win", () => {
    for (const [key, cfg] of Object.entries(BUSINESS_TYPES)) {
      const l = scopeLabelsFor(key);
      expect(businessTypeTerms(key)).toBe(cfg.terminology);
      expect(l.branch).toEqual({
        label: cfg.terminology.branch,
        pluralLabel: cfg.terminology.branches,
      });
      expect(l.team).toEqual({ label: cfg.terminology.team, pluralLabel: cfg.terminology.teams });
      expect(l.organization).toBeUndefined();
    }
    expect(scopeLabelsFor("gym").branch?.label).toBe("Location");
    expect(scopeLabelsFor("club").team?.pluralLabel).toBe("Squads");
    expect(scopeLabelsFor("unknown")).toEqual(scopeLabelsFor("academy"));
    expect(scopeLabelsFor("gym", { team: { label: "Squad" } }).team).toEqual({ label: "Squad" });
  });
  it("a business type gates only the roles some type lists (row 2.49)", () => {
    for (const [key, cfg] of Object.entries(BUSINESS_TYPES))
      for (const r of cfg.defaultRoles) expect(roleAllowedFor(key, r)).toBe(true);
    expect(roleAllowedFor("gym", "head_coach")).toBe(false);
    expect(roleAllowedFor("gym", "medical")).toBe(false);
    expect(roleAllowedFor("club", "medical")).toBe(false);
    expect(roleAllowedFor("academy", "head_coach")).toBe(true);
    expect(roleAllowedFor("unknown", "medical")).toBe(true);
    for (const open of ["dsl", "viewer", "guardian"])
      expect(roleAllowedFor("gym", open)).toBe(true);
  });
});

describe("validateBillingRegion", () => {
  const ok = {
    name: "Saudi Arabia",
    currency: "SAR",
    locale: "ar-SA",
    timezone: "Asia/Riyadh",
    taxBps: 1500,
    countries: ["SA"],
  };
  const others = [{ id: "reg_uae", name: "UAE" }];
  it("accepts a complete region", () => {
    expect(validateBillingRegion(ok, others)).toBeNull();
    expect(validateBillingRegion({ ...ok, taxBps: 0 }, others)).toBeNull();
  });
  it("refuses a duplicate name, a bad currency / locale / zone / tax and no countries", () => {
    expect(validateBillingRegion({ ...ok, name: " uae " }, others)).toMatch(/already exists/);
    expect(validateBillingRegion({ ...ok, name: "UAE" }, others, "reg_uae")).toBeNull();
    expect(validateBillingRegion({ ...ok, currency: "sar" }, others)).toMatch(/ISO 4217/);
    expect(validateBillingRegion({ ...ok, currency: "ZZZ" }, others)).toMatch(/ZZZ|currency/);
    expect(validateBillingRegion({ ...ok, locale: "en_AE" }, others)).toMatch(/language tag/);
    expect(validateBillingRegion({ ...ok, timezone: "Mars/Base" }, others)).toMatch(/time zone/);
    expect(validateBillingRegion({ ...ok, taxBps: 10_001 }, others)).toMatch(/Tax/);
    expect(validateBillingRegion({ ...ok, taxBps: 5.5 }, others)).toMatch(/Tax/);
    expect(validateBillingRegion({ ...ok, countries: [] }, others)).toMatch(/country/);
    expect(validateBillingRegion({ ...ok, countries: ["SA", "SA"] }, others)).toMatch(/once/);
    expect(validateBillingRegion({ ...ok, countries: ["sa"] }, others)).toMatch(/ISO country/);
  });
});
