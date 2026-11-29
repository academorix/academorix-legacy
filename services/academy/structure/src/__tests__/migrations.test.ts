import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

describe("structure migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    for (const t of [
      "structure_regions",
      "structure_organizations",
      "structure_branches",
      "structure_team_profiles",
      "structure_custom_attributes",
    ])
      expect(s.get(t)).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
  });

  it("seasons, windows and age rules live only in tenancy (row 2.40)", async () => {
    const s = await rlsState(await getOrm());
    for (const t of ["structure_seasons", "structure_registration_windows", "structure_age_rules"])
      expect(s.has(t)).toBe(false);
  });

  it("global-by-design tables are exactly the known list", async () => {
    const s = await rlsState(await getOrm());
    const global = [...s.values()]
      .filter((t) => !t.enabled)
      .map((t) => t.table)
      .sort();
    // Structure has no global tables (all are tenant-owned)
    expect(global).toEqual([]);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
