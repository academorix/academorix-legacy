import { describe, expect, it } from "vitest";

import {
  academiesInReach,
  groupRoleProblem,
  isOrgAction,
  isOrgRole,
  memberChangeProblem,
  orgCan,
  orgMayTake,
  reachProblem,
  rollupStale,
  rollupTotals,
  ROLLUP_MAX_AGE_MS,
  type AcademyRollup,
  type OrgReach,
} from "../organizations";

const ALL = ["ten_a", "ten_b", "ten_c"];

describe("organization roles", () => {
  it("owner does everything; admin creates and renames; viewer only views", () => {
    expect(orgCan("owner", "move_academy")).toBe(true);
    expect(orgCan("admin", "create_academy")).toBe(true);
    expect(orgCan("admin", "move_academy")).toBe(false);
    expect(orgCan("viewer", "view")).toBe(true);
    expect(orgCan("viewer", "create_academy")).toBe(false);
    expect(orgCan("viewer", "view_safeguarding_count")).toBe(false);
    expect(orgCan(null, "view")).toBe(false);
  });

  it("single sign-on: owners, and admins who reach every academy; SCIM tokens: owners only", () => {
    expect(orgMayTake({ role: "owner", academyIds: null }, "manage_sso")).toBe(true);
    expect(orgMayTake({ role: "admin", academyIds: null }, "manage_sso")).toBe(true);
    expect(orgMayTake({ role: "admin", academyIds: ["ten_a"] }, "manage_sso")).toBe(false);
    expect(orgMayTake({ role: "viewer", academyIds: null }, "manage_sso")).toBe(false);
    expect(orgMayTake({ role: "owner", academyIds: null }, "mint_scim_token")).toBe(true);
    expect(orgMayTake({ role: "admin", academyIds: null }, "mint_scim_token")).toBe(false);
    expect(orgMayTake(null, "manage_sso")).toBe(false);
    // Other actions keep the role table: a chosen-academy admin still renames.
    expect(orgMayTake({ role: "admin", academyIds: ["ten_a"] }, "rename")).toBe(true);
    expect(isOrgAction("manage_sso")).toBe(true);
    expect(isOrgAction("delete_everything")).toBe(false);
  });

  it("a directory group never gives more than the member who maps it holds", () => {
    const owner: OrgReach = { role: "owner", academyIds: null };
    const wideAdmin: OrgReach = { role: "admin", academyIds: null };
    const narrowAdmin: OrgReach = { role: "admin", academyIds: ["ten_a"] };
    const viewer: OrgReach = { role: "viewer", academyIds: null };
    expect(groupRoleProblem(owner, ALL, { role: "admin", academyIds: null })).toBeNull();
    expect(groupRoleProblem(owner, ALL, { role: "owner", academyIds: null })).toMatch(/owner/);
    expect(groupRoleProblem(wideAdmin, ALL, { role: "admin", academyIds: ["ten_b"] })).toBeNull();
    expect(groupRoleProblem(wideAdmin, ALL, { role: "viewer", academyIds: null })).toBeNull();
    expect(groupRoleProblem(viewer, ALL, { role: "admin", academyIds: null })).toMatch(/above/);
    expect(groupRoleProblem(narrowAdmin, ["ten_a"], { role: "viewer", academyIds: null })).toMatch(
      /every academy/,
    );
    expect(
      groupRoleProblem(narrowAdmin, ["ten_a"], { role: "viewer", academyIds: ["ten_b"] }),
    ).toMatch(/reach/);
    expect(groupRoleProblem(owner, ALL, { role: "viewer", academyIds: ["ten_x"] })).toMatch(
      /reach/,
    );
  });

  it("recognises role keys only", () => {
    expect(isOrgRole("admin")).toBe(true);
    expect(isOrgRole("coach")).toBe(false);
    expect(isOrgRole(null)).toBe(false);
  });
});

describe("reach", () => {
  it("owners and all-academy members reach every academy; chosen reach is narrowed", () => {
    expect(academiesInReach({ role: "owner", academyIds: ["ten_a"] }, ALL)).toEqual(ALL);
    expect(academiesInReach({ role: "admin", academyIds: null }, ALL)).toEqual(ALL);
    expect(academiesInReach({ role: "viewer", academyIds: ["ten_c", "ten_x"] }, ALL)).toEqual([
      "ten_c",
    ]);
  });

  it("refuses an owner with chosen academies, an empty choice and a foreign academy", () => {
    expect(reachProblem({ role: "owner", academyIds: ["ten_a"] }, ALL)).toMatch(/every academy/);
    expect(reachProblem({ role: "admin", academyIds: [] }, ALL)).toMatch(/at least one/);
    expect(reachProblem({ role: "admin", academyIds: ["ten_z"] }, ALL)).toMatch(/not in this/);
    expect(reachProblem({ role: "viewer", academyIds: ["ten_b"] }, ALL)).toBeNull();
  });
});

describe("member changes", () => {
  const base = { self: false, owners: 2 } as const;

  it("never leaves the organization without an owner", () => {
    expect(
      memberChangeProblem({ ...base, actor: "owner", current: "owner", next: "admin", owners: 1 }),
    ).toMatch(/at least one owner/);
    expect(
      memberChangeProblem({
        actor: "owner",
        self: true,
        current: "owner",
        next: null,
        owners: 1,
      }),
    ).toMatch(/at least one owner/);
    expect(
      memberChangeProblem({ ...base, actor: "owner", current: "owner", next: null }),
    ).toBeNull();
  });

  it("admins manage viewers only", () => {
    expect(
      memberChangeProblem({ ...base, actor: "admin", current: null, next: "viewer" }),
    ).toBeNull();
    expect(
      memberChangeProblem({ ...base, actor: "admin", current: "viewer", next: null }),
    ).toBeNull();
    expect(memberChangeProblem({ ...base, actor: "admin", current: null, next: "admin" })).toMatch(
      /only an owner/,
    );
    expect(
      memberChangeProblem({ ...base, actor: "admin", current: "viewer", next: "admin" }),
    ).toMatch(/only an owner/);
    expect(memberChangeProblem({ ...base, actor: "admin", current: "owner", next: null })).toMatch(
      /only an owner/,
    );
  });

  it("anyone may leave; a viewer manages nobody else", () => {
    expect(
      memberChangeProblem({
        actor: "viewer",
        self: true,
        current: "viewer",
        next: null,
        owners: 1,
      }),
    ).toBeNull();
    expect(
      memberChangeProblem({ ...base, actor: "viewer", current: null, next: "viewer" }),
    ).toMatch(/can't manage/);
  });
});

describe("roll-up", () => {
  const row = (over: Partial<AcademyRollup>): AcademyRollup => ({
    tenantId: "ten_a",
    currency: "AED",
    activeAthletes: 10,
    overdueInvoices: 2,
    overdueMinor: 50_000,
    collected30dMinor: 120_000,
    safeguardingConcerns30d: 1,
    ...over,
  });

  it("adds counts, and money per currency only", () => {
    const t = rollupTotals([
      row({}),
      row({ tenantId: "ten_b", overdueMinor: 1_000, collected30dMinor: 2_000 }),
      row({
        tenantId: "ten_c",
        currency: "BHD",
        overdueMinor: 7,
        collected30dMinor: 9,
        safeguardingConcerns30d: null,
      }),
    ]);
    expect(t).toEqual({
      academies: 3,
      activeAthletes: 30,
      overdueInvoices: 6,
      safeguardingConcerns30d: 2,
      money: [
        { currency: "AED", overdueMinor: 51_000, collected30dMinor: 122_000 },
        { currency: "BHD", overdueMinor: 7, collected30dMinor: 9 },
      ],
    });
  });

  it("hides the safeguarding total when no row shows it", () => {
    expect(
      rollupTotals([row({ safeguardingConcerns30d: null })]).safeguardingConcerns30d,
    ).toBeNull();
    expect(rollupTotals([]).money).toEqual([]);
  });

  it("is stale when dirty, never refreshed, or older than the max age", () => {
    const now = new Date("2026-10-16T12:00:00Z");
    expect(rollupStale({ dirty: true, refreshedAt: now }, now)).toBe(true);
    expect(rollupStale({ dirty: false, refreshedAt: null }, now)).toBe(true);
    expect(
      rollupStale(
        { dirty: false, refreshedAt: new Date(now.getTime() - ROLLUP_MAX_AGE_MS - 1) },
        now,
      ),
    ).toBe(true);
    expect(rollupStale({ dirty: false, refreshedAt: now }, now)).toBe(false);
  });
});
