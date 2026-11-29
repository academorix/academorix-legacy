import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

const TENANT_TABLES = [
  "rpt_teams",
  "rpt_athletes",
  "rpt_enrollments",
  "rpt_sessions",
  "rpt_marks",
  "rpt_invoices",
  "rpt_collections",
  "rpt_refunds",
  "rpt_payment_attempts",
  "rpt_leads",
  "rpt_people",
  "rpt_settings",
  "saved_reports",
  "report_schedules",
  // queued jobs' input (ACA-2467, migration 7)
  "job_inputs",
];

describe("reports migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    for (const t of TENANT_TABLES)
      expect({ t, ...s.get(t) }).toMatchObject({
        t,
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
  });

  it("global-by-design tables are exactly the known list", async () => {
    const s = await rlsState(await getOrm());
    expect([...s.values()].filter((t) => !t.enabled).map((t) => t.table)).toEqual([
      "schedule_index",
    ]);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
