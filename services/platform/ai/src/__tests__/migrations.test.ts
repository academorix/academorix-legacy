import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

const TENANT_TABLES = [
  "ai_settings",
  "ai_usage",
  "ai_usage_monthly",
  "ai_member_caps",
  "ai_credit_alerts",
  "ai_credit_holds",
  "ai_external_usage",
  "ai_video_usage",
  "ai_outside_calls",
  "ai_channel_costs",
];

describe("ai migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    for (const t of TENANT_TABLES)
      expect({ table: t, ...s.get(t) }).toMatchObject({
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
