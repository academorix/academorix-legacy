import { describe, expect, it } from "vitest";

import {
  academiesInReach,
  isOrgRole,
  memberChangeProblem,
  orgCan,
  reachProblem,
  rollupStale,
  rollupTotals,
  ROLLUP_MAX_AGE_MS,
  type AcademyRollup,
} from "./organizations";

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
