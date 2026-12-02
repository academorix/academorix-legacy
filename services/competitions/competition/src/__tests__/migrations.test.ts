import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

const TENANT_TABLES = [
  "comp_teams",
  "comp_athletes",
  "comp_squads",
  "comp_guardians",
  "competitions",
  "competition_entries",
  "fixtures",
  "match_events",
  "ladders",
  "ladder_players",
  "ladder_challenges",
  "comp_team_site",
  "scoreboard_links",
];

describe("competition migrations", () => {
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

  it("the only global-by-design table is scoreboard_tokens (hash + ids, no PII)", async () => {
    const s = await rlsState(await getOrm());
    expect([...s.values()].filter((t) => !t.enabled).map((t) => t.table)).toEqual([
      "scoreboard_tokens",
    ]);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
