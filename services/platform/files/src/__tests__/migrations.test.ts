import { describe, expect, it } from "vitest";

import { withGlobal } from "@academorix/db";
import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

describe("files migrations", () => {
  it("files is tenant-owned with RLS enabled + forced; only the work queues are global", async () => {
    const s = await rlsState(await getOrm());
    expect(s.get("files")).toMatchObject({
      enabled: true,
      forced: true,
      has_policy: true,
      has_tenant_id: true,
    });
    // scan_queue / export_expiry / object_cleanup: ids + object key only, read across tenants by
    // the scan sweeper, the export purge and the object-cleanup sweep (no tenant data a request
    // can reach, so no isolation test: `object-cleanup.test.ts` covers its rules).
    expect(
      [...s.values()]
        .filter((t) => !t.enabled)
        .map((t) => t.table)
        .sort(),
    ).toEqual(["export_expiry", "object_cleanup", "scan_queue"]);
  });

  it("object_cleanup has its unique (bucket, object_key) key, the due index and the bucket check", async () => {
    const orm = await getOrm();
    const defs = await withGlobal(orm, (em) =>
      em.execute<{ def: string }[]>(
        `SELECT indexdef AS def FROM pg_indexes WHERE tablename = 'object_cleanup'`,
      ),
    );
    const all = defs.map((d) => d.def).join("\n");
    expect(all).toMatch(/UNIQUE INDEX .*\(bucket, object_key\)/);
    expect(all).toMatch(/object_cleanup_due_idx .*\(next_attempt_at\)/);
    const checks = await withGlobal(orm, (em) =>
      em.execute<{ def: string }[]>(
        `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
          WHERE conrelid = 'object_cleanup'::regclass AND contype = 'c'`,
      ),
    );
    expect(checks.map((c) => c.def).join("\n")).toContain("care-files");
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
