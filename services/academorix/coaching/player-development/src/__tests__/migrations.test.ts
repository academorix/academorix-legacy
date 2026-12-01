import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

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
  "metric_readings",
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
  "coach_notes",
  "dev_settings",
  "card_settings",
  "shares",
  "special_cards",
  "card_photos",
  "card_avatars",
  "athlete_match_stats",
  "athlete_season_stats",
  "milestone_awards",
  "event_outbox",
  "grading_sessions",
  "grading_candidates",
];

/**
 * Global by design (ids only): the tenants the daily goals job iterates, and the share-token
 * hashes that resolve a public `/s/<token>` to its tenant.
 */
const GLOBAL_TABLES = ["known_tenants", "share_tokens"];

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

  it("the only global-by-design tables are known_tenants and share_tokens (ids only)", async () => {
    const s = await rlsState(await getOrm());
    expect(
      [...s.values()]
        .filter((t) => !t.enabled)
        .map((t) => t.table)
        .sort(),
    ).toEqual(GLOBAL_TABLES);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
