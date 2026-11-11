import { describe, expect, it } from "vitest";

import { validateTeamImport, type TeamImportContext } from "./team-import";

const ctx: TeamImportContext = {
  branches: [
    { scopeId: "scp_a", name: "Marina" },
    { scopeId: "scp_b", name: "Jumeirah" },
  ],
  sports: [{ key: "football", name: "Football" }],
  existing: [{ branchScopeId: "scp_a", name: "U12 Red" }],
};

describe("validateTeamImport", () => {
  it("creates typed rows with the form's defaults", () => {
    const r = validateTeamImport("name,branch,sport,age_group\nU10 Blue,marina,Football,U10", ctx);
    expect(r.valid).toBe(1);
    expect(r.rows[0]!.row).toEqual({
      name: "U10 Blue",
      branchScopeId: "scp_a",
      sportKey: "football",
      ageGroup: "U10",
      level: "development",
      capacity: 18,
    });
  });

  it("flags missing columns as a file error", () => {
    expect(validateTeamImport("name,branch\nA,Marina", ctx).fileErrors[0]).toMatch(/sport/);
  });

  it("rejects unknown branch, sport, level and bad capacity", () => {
    const r = validateTeamImport(
      "name,branch,sport,age_group,level,capacity\nX,Nowhere,curling,U9,pro,0",
      ctx,
    );
    expect(r.rows[0]!.errors.map((e) => e.field)).toEqual(["branch", "sport", "level", "capacity"]);
    expect(r.valid).toBe(0);
  });

  it("needs a branch only when the academy has more than one", () => {
    const one = { ...ctx, branches: [ctx.branches[0]!] };
    expect(validateTeamImport("name,sport,age_group\nU8,football,U8", one).valid).toBe(1);
    expect(validateTeamImport("name,sport,age_group\nU8,football,U8", ctx).valid).toBe(0);
  });

  it("refuses a team that exists or repeats in the file (safe retries)", () => {
    const r = validateTeamImport(
      "name,branch,sport,age_group\nu12 red,Marina,football,U12\nU9,Marina,football,U9\nU9,Marina,football,U9",
      ctx,
    );
    expect(r.rows.map((x) => !!x.row)).toEqual([false, true, false]);
  });
});

describe("defaultImportSeasonId", () => {
  it("uses the active season, else the only upcoming one, else none", async () => {
    const { defaultImportSeasonId } = await import("./team-import");
    expect(defaultImportSeasonId([])).toBeNull();
    expect(defaultImportSeasonId([{ id: "a", status: "upcoming" }])).toBe("a");
    expect(
      defaultImportSeasonId([
        { id: "a", status: "upcoming" },
        { id: "b", status: "active" },
      ]),
    ).toBe("b");
    expect(
      defaultImportSeasonId([
        { id: "a", status: "upcoming" },
        { id: "b", status: "upcoming" },
      ]),
    ).toBeNull();
    expect(defaultImportSeasonId([{ id: "a", status: "closed" }])).toBeNull();
  });
});
