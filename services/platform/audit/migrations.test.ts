import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "./orm";

describe("audit migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    for (const t of ["audit_events", "audit_heads"])
      expect(s.get(t)).toMatchObject({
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
    expect(global).toEqual([].sort());
  });

  it("actor_kind (F24) is a nullable text column with a kind check, and the log stays RLS-forced", async () => {
    const orm = await getOrm();
    const cols = await orm.em
      .fork()
      .getConnection()
      .execute(
        `SELECT is_nullable FROM information_schema.columns
          WHERE table_name = 'audit_events' AND column_name = 'actor_kind'`,
      );
    expect(cols).toEqual([{ is_nullable: "YES" }]);
    const checks = await orm.em
      .fork()
      .getConnection()
      .execute(
        `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
          WHERE conname = 'audit_events_actor_kind_check'`,
      );
    expect(checks).toHaveLength(1);
    for (const kind of ["user", "agent", "service", "system", "job"])
      expect(checks[0]?.def).toContain(`'${kind}'`);
    const s = await rlsState(orm);
    expect(s.get("audit_events")).toMatchObject({ enabled: true, forced: true, has_policy: true });
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
