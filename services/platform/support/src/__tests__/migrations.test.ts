import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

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
        // ACA-1054: platform incidents and their updates, operators only (no academy in a row).
        "platform_incident_updates",
        "platform_incidents",
        // ACA-1015: Ops proposals to lead academies and their history, operators only.
        "ops_proposal_events",
        "ops_proposals",
        // ACA-2636: Ops sales leads, operators with `support` only (a prospect, not an academy's row).
        "sales_leads",
      ].sort(),
    );
  });

  it("the operator trail tables are append-only in the database", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    await conn.execute(`
      INSERT INTO operator_tenant_log (id, tenant_id, operator_user_id, operator_name, kind, action, body, created_at)
      VALUES (gen_random_uuid(), null, gen_random_uuid(), 'Trail Test', 'action', 'test.append_only', 'append-only test row', now())
    `);
    await conn.execute(`
      INSERT INTO operator_roster_changes (id, user_id, change, capabilities, changed_by, reason, changed_at)
      VALUES (gen_random_uuid(), gen_random_uuid(), 'added', ARRAY['support'], null, 'append-only test row', now())
    `);
    for (const [table, column] of [
      ["operator_tenant_log", "body"],
      ["operator_roster_changes", "reason"],
    ] as const) {
      await expect(conn.execute(`UPDATE ${table} SET ${column} = 'rewritten'`)).rejects.toThrow(
        /append-only/,
      );
      await expect(conn.execute(`DELETE FROM ${table}`)).rejects.toThrow(/append-only/);
    }
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
