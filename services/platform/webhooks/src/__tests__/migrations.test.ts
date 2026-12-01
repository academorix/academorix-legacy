import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

describe("webhooks migrations", () => {
  it("every table is tenant-owned with RLS enabled + forced", async () => {
    const s = await rlsState(await getOrm());
    for (const t of ["webhook_endpoints", "webhook_deliveries"])
      expect(s.get(t)).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
