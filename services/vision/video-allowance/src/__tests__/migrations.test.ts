import { describe, expect, it } from "vitest";

import { rlsState } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

/*
 * video-allowance migrations (ACA-2796 packs, ACA-2797 usage ledger). No entities (raw SQL, as the
 * carved tenancy and ai code was), so there is no entity/migration drift to check. Every
 * tenant-owned table has RLS ENABLE + FORCE with a tenant policy; the one global-by-design table
 * is `video_usage_tenants` (ids only, the academies the ledger's jobs visit).
 */
const GLOBAL_BY_DESIGN = new Set(["video_usage_tenants"]);

describe("video-allowance migrations", () => {
  it("exactly the known tables, each tenant table RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    expect([...s.keys()].sort()).toEqual([
      "video_allowance_copies",
      "video_top_up_spends",
      "video_top_ups",
      "video_usage",
      "video_usage_alerts",
      "video_usage_copies",
      "video_usage_tenants",
    ]);
    for (const [table, t] of s) {
      if (GLOBAL_BY_DESIGN.has(table)) continue;
      expect(t, table).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
    }
  });
});
