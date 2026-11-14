import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "./orm";

const TENANT_TABLES = [
  "athletes",
  "athlete_status_changes",
  "guardians",
  "guardian_links",
  "athlete_documents",
  "enrollments",
  "transfers",
  "team_refs",
  "trial_sessions",
  "leads",
  "lead_activities",
  "trial_bookings",
  "registrations",
  "waitlist_entries",
  "offers",
  "tenant_roots",
  "trial_slots",
  "trial_candidates",
  "family_invites",
  "guest_visits",
];

/**
 * Global by design, ids only: tenant ids + due times for the scheduled sweep, and the invite
 * inbox (which academy holds an invite for which user, spec 052).
 */
const GLOBAL_TABLES = ["facts_owed_tenants", "family_invite_inbox", "sweep_schedule"];

describe("people migrations", () => {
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

  it("the tables without RLS are exactly the global-by-design list", async () => {
    const s = await rlsState(await getOrm());
    expect([...s.values()].filter((t) => !t.enabled).map((t) => t.table)).toEqual(GLOBAL_TABLES);
    expect([...s.keys()].sort()).toEqual([...TENANT_TABLES, ...GLOBAL_TABLES].sort());
  });

  it("history tables are append-only", async () => {
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ tgname: string }[]>(
        "SELECT tgname FROM pg_trigger WHERE tgname IN ('athlete_status_changes_no_update', 'lead_activities_no_update')",
      );
    expect(rows.map((r) => r.tgname).sort()).toEqual([
      "athlete_status_changes_no_update",
      "lead_activities_no_update",
    ]);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
