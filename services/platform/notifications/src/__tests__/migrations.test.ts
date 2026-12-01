import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { WORKFLOW_GLOBAL_TABLES } from "@academorix/workflows";
import { getOrm } from "../database/orm";

const GLOBAL = [
  "assistant_whatsapp_contacts",
  "assistant_whatsapp_inbound",
  "known_tenants",
  "qa_outbox",
  "platform_copy_versions",
  "whatsapp_templates",
  ...WORKFLOW_GLOBAL_TABLES,
].sort();

describe("notifications migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    expect(s.size).toBeGreaterThan(0);
    for (const [t, st] of [...s].filter(([name]) => !GLOBAL.includes(name)))
      expect(st, t).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
  });

  it("the global-by-design tables are exactly the known list", async () => {
    const s = await rlsState(await getOrm());
    expect(
      [...s.values()]
        .filter((t) => !t.enabled)
        .map((t) => t.table)
        .sort(),
    ).toEqual(GLOBAL);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
