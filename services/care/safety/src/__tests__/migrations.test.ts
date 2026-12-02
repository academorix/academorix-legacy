import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

const TENANT_TABLES = [
  "athletes",
  "athlete_guardians",
  "athlete_teams",
  "directory",
  "staff",
  "dsl_rota",
  "pickup_authorisations",
  // ACA-2769: the last guardian-linked seq applied per child and guardian
  "guardian_link_versions",
  "pickup_codes",
  "pickup_events",
  "timeline_marks",
  "session_starts",
  "consents",
  // ACA-2584: paper consent forms (append-only evidence)
  "consent_paper_forms",
  "access_log",
  "safeguarding_cases",
  "case_counters",
  "credentials",
  "credential_training",
  "safety_settings",
  "incidents",
  "emergency_broadcasts",
  "emergency_recipients",
];

describe("safety migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    for (const t of TENANT_TABLES)
      expect(s.get(t), t).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
  });

  it("global-by-design tables are exactly the known list", async () => {
    const s = await rlsState(await getOrm());
    expect([...s.values()].filter((t) => !t.enabled).map((t) => t.table)).toEqual([
      "known_tenants",
    ]);
  });

  it("safeguarding cases carry the restrictive DSL policy", async () => {
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ permissive: string }[]>(
        "SELECT permissive FROM pg_policies WHERE tablename = 'safeguarding_cases' AND policyname = 'safeguarding_cases_dsl_only'",
      );
    expect(rows[0]?.permissive).toBe("RESTRICTIVE");
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
