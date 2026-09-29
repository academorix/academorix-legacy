import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "../lib/schema-checks";
import { getOrm } from "./orm";

const TENANT_TABLES = [
  "dev_teams",
  "dev_athletes",
  "dev_enrollments",
  "dev_guardians",
  "dev_attendance_marks",
  "dev_tenant",
  "cards",
  "assessments",
  "card_suggestions",
  "test_sessions",
  "test_results",
  "pathways",
  "pathway_recommendations",
  "promotions",
  "prospects",
  "scouting_notes",
  "watch_lists",
  "award_templates",
  "awards",
  "goals",
  "goal_check_ins",
  "goal_cheers",
  "dev_settings",
];

/** Global by design (ids only): the tenants the daily goals job iterates. */
const GLOBAL_TABLES = ["known_tenants"];

describe("development migrations", () => {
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

  it("the only global-by-design table is known_tenants (ids only)", async () => {
    const s = await rlsState(await getOrm());
    expect([...s.values()].filter((t) => !t.enabled).map((t) => t.table)).toEqual(GLOBAL_TABLES);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
