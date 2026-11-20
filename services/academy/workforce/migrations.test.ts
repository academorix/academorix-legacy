import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "./orm";

const TENANT_TABLES = [
  "workforce_shifts",
  "workforce_assignments",
  "workforce_swaps",
  "workforce_availability",
  "workforce_leave_requests",
  "workforce_leave_balances",
  "workforce_clock_events",
  "workforce_shift_templates",
  "workforce_shift_template_slots",
  "workforce_devices",
];

describe("workforce migrations", () => {
  it("every table is tenant-owned with RLS enabled + forced", async () => {
    const s = await rlsState(await getOrm());
    for (const t of TENANT_TABLES)
      expect(s.get(t), t).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
    expect([...s.values()].filter((t) => !t.enabled).map((t) => t.table)).toEqual([]);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
