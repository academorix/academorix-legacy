import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "./orm";

describe("support migrations (criterion 8.1)", () => {
  it("academy grants, tickets and ticket messages are tenant-owned with RLS enabled + forced", async () => {
    const s = await rlsState(await getOrm());
    for (const t of ["support_grants", "support_tickets", "support_ticket_messages"])
      expect(s.get(t)).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
  });

  it("global-by-design tables are exactly the known list (code-enforced access)", async () => {
    const s = await rlsState(await getOrm());
    const global = [...s.values()]
      .filter((t) => !t.enabled)
      .map((t) => t.table)
      .sort();
    expect(global).toEqual(
      [
        "account_grants",
        // I3: hourly health counts, operators only (no academy or person in a row).
        "health_samples",
        "impersonation_requests",
        "impersonation_sessions",
        "operator_roster",
        "operator_roster_changes",
        "operator_tenant_log",
      ].sort(),
    );
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
