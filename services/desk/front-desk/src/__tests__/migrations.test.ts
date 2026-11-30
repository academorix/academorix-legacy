import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

/** Global by design: tenant ids the redaction cron visits (no PII). */
const GLOBAL = ["desk_tenants"];

describe("frontdesk migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    for (const [t, st] of s) {
      if (GLOBAL.includes(t)) continue;
      expect(st, t).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
    }
  });

  it("the global-by-design tables are exactly the known list", async () => {
    const s = await rlsState(await getOrm());
    expect(
      [...s.values()]
        .filter((t) => !t.enabled)
        .map((t) => t.table)
        .sort(),
    ).toEqual(GLOBAL);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
