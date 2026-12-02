import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

const TENANT_TABLES = [
  "teams",
  "roster_members",
  "person_links",
  "resources",
  "calendar_settings",
  "ratio_rules",
  "series",
  "events",
  "rsvps",
  "calendar_feeds",
  "busy_blocks",
  "facility_slots",
  "private_coach_profiles",
  "private_bookings",
  "session_bookings",
  "import_batches",
];

describe("scheduling migrations", () => {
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
    const global = [...s.values()].filter((t) => !t.enabled).map((t) => t.table);
    expect(global).toEqual(["feed_tokens"]);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
