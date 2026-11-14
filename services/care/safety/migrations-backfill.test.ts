import { readFileSync } from "node:fs";

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";

import { authAs, grant } from "../../lib/testing";
import { opsWorld, type OpsWorld } from "../../academy/scheduling/test-world";
import { getOrm } from "./orm";

/*
 * Migration 7's backfill (review B1): every broadcast stored before it was handed off in full, so
 * it must come out notified. The table has RLS ENABLE + FORCE and the migrator doesn't bypass it,
 * so the block runs here the way the migrator runs it: on one connection with no tenant set,
 * confined like every ORM session (rls-role.ts), against a row shaped as migration 6 left it.
 * Without its `app.bypass_rls` wrapper the UPDATE matches no row and this test fails.
 */

const block = () => {
  const sql = readFileSync(
    new URL("./migrations/7_emergency_notified.up.sql", import.meta.url),
    "utf8",
  );
  const body = sql.split("-- backfill:begin")[1]!.split("-- backfill:end")[0]!;
  return body
    .split(";")
    .map((s) => s.replace(/--.*$/gm, "").trim())
    .filter(Boolean);
};

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("embackfill");
});

describe("migration 7 backfill", () => {
  it("marks a broadcast stored before it as notified and fully handed off", async () => {
    const owner = authAs({ tenantID: w.tenantId, grants: [grant("owner", w.rootPath)] });
    const id = newPublicId("emergencyBroadcast");
    const uuid = fromPublicId("emergencyBroadcast", id);
    const tenant = fromPublicId("tenant", w.tenantId);
    // A row as migration 6 knew it (the new columns at their defaults), with two recipients.
    await withTenant(await getOrm(), owner, async (em) => {
      await em.execute(
        `INSERT INTO emergency_broadcasts (id, tenant_id, kind, title, message, sent_by, sent_by_name, sent_at)
         VALUES (?, ?, 'weather', 'Storm', 'Stay inside', ?, 'Owner', now() - interval '2 days')`,
        [uuid, tenant, fromPublicId("user", w.owner.userID)],
      );
      for (const name of ["A", "B"])
        await em.execute(
          `INSERT INTO emergency_recipients (broadcast_id, user_id, tenant_id, name, role)
           VALUES (?, ?, ?, ?, 'guardian')`,
          [uuid, fromPublicId("user", newPublicId("user")), tenant, name],
        );
    });

    // The migrator: no tenant context, one connection, the statements in order.
    const orm = await getOrm();
    await orm.em.fork({ disableContextResolution: true }).transactional(async (em) => {
      for (const statement of block()) await em.execute(statement);
    });

    const [row] = await withTenant(await getOrm(), owner, (em) =>
      em.execute<{ notified: boolean; completed: boolean; handed_off: number }[]>(
        `SELECT notified_at = sent_at AS notified, handoff_completed_at = sent_at AS completed, handed_off
           FROM emergency_broadcasts WHERE id = ?`,
        [uuid],
      ),
    );
    expect(row).toEqual({ notified: true, completed: true, handed_off: 2 });
  });
});
