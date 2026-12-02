// Academorix file contract:
// Purpose: payroll's migrations (ACA-2800): exactly the seven known tables, every tenant-owned one RLS enabled + forced with a tenant policy, entities and migrations in step.
// Boundary: encore test world of payroll (its own database); no other service.
// Runtime: vitest (encore test), written to run on the testbed (not run on the build box: owner rule 1 Dec)
// Governing contract: services/workforce/payroll/README.md

import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

/** Ids only, for the delivery cron: global by design (no tenant column, no RLS). */
const GLOBAL = ["known_tenants"];

describe("payroll migrations", () => {
  it("exactly the known tables", async () => {
    const s = await rlsState(await getOrm());
    expect([...s.keys()].sort()).toEqual([
      "event_outbox",
      "known_tenants",
      "ledger_postings",
      "pay_profiles",
      "pay_runs",
      "payroll_copies",
      "payroll_idempotency",
    ]);
  });

  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    for (const [t, st] of [...s].filter(([table]) => !GLOBAL.includes(table)))
      expect(st, t).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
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
