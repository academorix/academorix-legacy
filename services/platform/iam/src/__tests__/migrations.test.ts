/**
 * @file migrations.test.ts
 * @description iam's schema checks: every tenant-owned table (grants, versions, invites, the
 * team-coach sync, queued job input, safeguarding-lead requests and their 90-day confirmations,
 * the grant-changed outbox)
 * has RLS enabled and forced with a tenant policy, no table is left without RLS, and the entities agree with the migrations.
 *
 * Purpose: keep the iam database fail-closed per academy as tables are added.
 * Boundary: reads the schema only; writes nothing.
 * Runtime: `encore test` (needs the iam database).
 * Governing contract: ADR on tenant isolation (RLS ENABLE + FORCE); ACA-2881 for dsl_nominations;
 * ACA-2885 for dsl_grant_confirmations.
 */
import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

describe("iam migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    // job_inputs: queued jobs' input (ACA-2467, migration 8)
    // ownership_transfers: an academy's ownership offers (ACA-2774, migration 12)
    // dsl_nominations: requests to be the safeguarding lead (ACA-2881, migration 9)
    // dsl_grant_confirmations: the 90-day owner confirmations (ACA-2885, migration 10)
    // event_outbox: grant-changed staged with the grant (ACA-2929, migration 13)
    for (const t of [
      "grants",
      "grant_versions",
      "staff_invites",
      "team_coach_sync",
      "job_inputs",
      "ownership_transfers",
      "dsl_nominations",
      "dsl_grant_confirmations",
      "event_outbox",
    ])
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
