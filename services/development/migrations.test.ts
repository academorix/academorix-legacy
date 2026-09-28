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
];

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

  it("there are no global-by-design tables", async () => {
    const s = await rlsState(await getOrm());
    expect([...s.values()].filter((t) => !t.enabled).map((t) => t.table)).toEqual([]);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
