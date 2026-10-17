import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "./orm";

describe("tenancy migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    for (const t of [
      "business_entities",
      "scope_configs",
      "scopes",
      "structure_seasons",
      "structure_teams",
      "structure_staff",
      "structure_regions",
      "structure_nodes",
      "structure_registration_windows",
      "structure_age_rules",
      "scope_settings",
      "tenant_plans",
      "custom_domains",
      "tenant_subscriptions",
    ])
      expect(s.get(t)).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
  });

  it("global-by-design tables are exactly the known list", async () => {
    const s = await rlsState(await getOrm());
    const global = [...s.values()]
      .filter((t) => !t.enabled)
      .map((t) => t.table)
      .sort();
    // custom_domain_index: hostname → tenant routing data only (rows 20.15 / 20.27).
    expect(global).toEqual(
      ["account_members", "accounts", "custom_domain_index", "tenants"].sort(),
    );
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
