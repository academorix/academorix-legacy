import { describe, expect, it } from "vitest";

import { rlsState } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

/*
 * video-allowance migrations (ACA-2796). No entities (raw SQL, as the carved tenancy code was),
 * so there is no entity/migration drift to check. Every table is tenant-owned: RLS ENABLE + FORCE
 * with a tenant policy, and there is no global-by-design table.
 */
describe("video-allowance migrations", () => {
  it("exactly the known tables, each RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    expect([...s.keys()].sort()).toEqual([
      "video_allowance_copies",
      "video_top_up_spends",
      "video_top_ups",
    ]);
    for (const t of s.values())
      expect(t).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
  });
});
