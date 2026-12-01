import { describe, expect, it } from "vitest";

import { rlsState } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

describe("person-registry migrations", () => {
  // No entities (plain SQL via withGlobal), so there is no entity/migration drift to check.
  it("platform-level: no table carries tenant RLS; exactly the known tables", async () => {
    const s = await rlsState(await getOrm());
    expect([...s.keys()].sort()).toEqual(["link_requests", "lookup_log", "persons"]);
    for (const t of s.values()) expect(t).toMatchObject({ enabled: false, has_policy: false });
  });
});
