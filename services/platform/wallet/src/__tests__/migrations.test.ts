import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

describe("wallet migrations", () => {
  it("wallet_passes is tenant-owned with RLS enabled + forced", async () => {
    const s = await rlsState(await getOrm());
    expect(s.get("wallet_passes")).toMatchObject({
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
