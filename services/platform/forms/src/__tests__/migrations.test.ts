import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

describe("forms migrations", () => {
  it("every table is tenant-owned with RLS enabled + forced", async () => {
    const s = await rlsState(await getOrm());
    expect(s.get("form_definitions")).toMatchObject({
      enabled: true,
      forced: true,
      has_policy: true,
      has_tenant_id: true,
    });
    expect(s.get("form_assignments")).toMatchObject({
      enabled: true,
      forced: true,
      has_policy: true,
      has_tenant_id: true,
    });
    expect([...s.values()].filter((t) => !t.enabled)).toEqual([]);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
