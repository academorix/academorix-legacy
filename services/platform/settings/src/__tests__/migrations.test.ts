import { withGlobal } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

const TENANT_TABLES = ["scope_values", "value_history", "secret_values", "tenant_data_keys"];

describe("settings migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    for (const t of TENANT_TABLES)
      expect({ table: t, ...s.get(t) }).toMatchObject({
        table: t,
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
  });

  it("global-by-design tables are exactly the known list", async () => {
    const s = await rlsState(await getOrm());
    const global = [...s.values()]
      .filter((t) => !t.enabled)
      .map((t) => t.table)
      .sort();
    // platform values (operators), a person's own values, and their history.
    expect(global).toEqual(["global_history", "platform_values", "user_values"]);
  });

  it("history is append-only", async () => {
    const orm = await getOrm();
    // Insert a row first - triggers fire per-row, so an empty table returns []. The refused DELETE
    // aborts the transaction, so the insert and the delete share one that is rolled back.
    await expect(
      withGlobal(orm, async (em) => {
        await em.execute(`
          INSERT INTO global_history (id, layer, ref, key, before, after, version, actor, at)
          VALUES (gen_random_uuid(), 'platform', '', 'test', null, '{}', 1, 'usr_test', now())
        `);
        await em.execute(`DELETE FROM global_history`);
      }),
    ).rejects.toThrow(/append-only/);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
