import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

describe("iam migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    // job_inputs: queued jobs' input (ACA-2467, migration 8)
    for (const t of ["grants", "grant_versions", "staff_invites", "team_coach_sync", "job_inputs"])
      expect(s.get(t)).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
  });

  it("no table is left without RLS", async () => {
    const s = await rlsState(await getOrm());
    expect([...s.values()].filter((t) => !t.enabled).map((t) => t.table)).toEqual([]);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
