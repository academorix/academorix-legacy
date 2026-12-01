import { readFileSync } from "node:fs";

import { fromPublicId, newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";

import {
  opsWorld,
  type OpsWorld,
} from "../../../../operations/scheduling/src/__tests__/test-world";
import { getOrm } from "../database/orm";

/*
 * Migration 8's backfill (review B1): every broadcast stored before it was handed off in full, so
 * it must come out notified. The table has RLS ENABLE + FORCE and the migrator doesn't bypass it,
 * so the block runs here the way the migrator runs it: on one connection with no tenant set,
 * confined like every ORM session (rls-role.ts), against a row shaped as the earlier migrations left it.
 * Without its `app.bypass_rls` wrapper the UPDATE matches no row and this test fails.
 */

const block = (file = "8_emergency_notified.up.sql") => {
  const sql = readFileSync(new URL(`../database/migrations/${file}`, import.meta.url), "utf8");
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

const ROLLBACK = new Error("rollback: the test asserts inside and leaves nothing behind");

describe("migration 8 backfill", () => {
  it("marks a broadcast stored before it as notified and fully handed off (rolled back after)", async () => {
    const id = newPublicId("emergencyBroadcast");
    const uuid = fromPublicId("emergencyBroadcast", id);
    const tenant = fromPublicId("tenant", w.tenantId);
    const orm = await getOrm();
    let row: Record<string, unknown> | undefined;
    // One transaction on one connection: set the row up, run the block exactly as the migrator
    // does (no tenant set, confined like every ORM session), read it back, then roll everything
    // back so the shared test cluster keeps no trace of the UPDATE.
    await orm.em
      .fork({ disableContextResolution: true })
      .transactional(async (em) => {
        await em.execute("SELECT set_config('app.bypass_rls', 'on', true)");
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
        await em.execute("SELECT set_config('app.bypass_rls', '', true)");
        await em.execute("SELECT set_config('app.tenant_id', '', true)");
        for (const statement of block()) await em.execute(statement);
        await em.execute("SELECT set_config('app.bypass_rls', 'on', true)");
        [row] = await em.execute<Record<string, unknown>[]>(
          `SELECT notified_at = sent_at AS notified, sent_recorded_at = sent_at AS recorded,
                  handoff_completed_at = sent_at AS completed, handed_off
             FROM emergency_broadcasts WHERE id = ?`,
          [uuid],
        );
        throw ROLLBACK;
      })
      .catch((e: unknown) => {
        if (e !== ROLLBACK) throw e;
      });
    expect(row).toEqual({ notified: true, recorded: true, completed: true, handed_off: 2 });
  });
});

describe("migration 10 backfill (ACA-2190)", () => {
  it("marks the recipients an earlier alert had handed off, in recipient order (rolled back after)", async () => {
    const tenant = fromPublicId("tenant", w.tenantId);
    const orm = await getOrm();
    const owner = fromPublicId("user", w.owner.userID);
    const partial = fromPublicId("emergencyBroadcast", newPublicId("emergencyBroadcast"));
    const full = fromPublicId("emergencyBroadcast", newPublicId("emergencyBroadcast"));
    const unsent = fromPublicId("emergencyBroadcast", newPublicId("emergencyBroadcast"));
    const inflight = fromPublicId("emergencyBroadcast", newPublicId("emergencyBroadcast"));
    const users = Array.from({ length: 3 }, () => fromPublicId("user", newPublicId("user"))).sort();
    let rows: { broadcast: string; user: string; notified: boolean }[] = [];
    let asked: { broadcast: string; asked: boolean }[] = [];
    await orm.em
      .fork({ disableContextResolution: true })
      .transactional(async (em) => {
        await em.execute("SELECT set_config('app.bypass_rls', 'on', true)");
        const insert = (id: string, extra: string) =>
          em.execute(
            `INSERT INTO emergency_broadcasts (id, tenant_id, kind, title, message, sent_by, sent_by_name, sent_at,
                                               notified_at, handed_off, handoff_completed_at)
             VALUES (?, ?, 'weather', 'Storm', 'Stay inside', ?, 'Owner', now() - interval '2 days', ${extra})`,
            [id, tenant, owner],
          );
        // One alert handed off to the first of three recipients, one handed off in full, one not at all.
        await insert(partial, "now() - interval '2 days', 1, NULL");
        await insert(full, "now() - interval '2 days', 3, now() - interval '2 days'");
        await insert(unsent, "NULL, 0, NULL");
        // One alert still mid-send at deploy: sent minutes ago, first recipient handed off.
        await em.execute(
          `INSERT INTO emergency_broadcasts (id, tenant_id, kind, title, message, sent_by, sent_by_name, sent_at,
                                             notified_at, handed_off, handoff_completed_at)
           VALUES (?, ?, 'weather', 'Storm', 'Stay inside', ?, 'Owner', now() - interval '5 minutes',
                   now() - interval '5 minutes', 1, NULL)`,
          [inflight, tenant, owner],
        );
        for (const b of [partial, full, unsent, inflight])
          for (const u of users)
            await em.execute(
              `INSERT INTO emergency_recipients (broadcast_id, user_id, tenant_id, name, role)
               VALUES (?, ?, ?, 'G', 'guardian')`,
              [b, u, tenant],
            );
        await em.execute("SELECT set_config('app.bypass_rls', '', true)");
        await em.execute("SELECT set_config('app.tenant_id', '', true)");
        for (const statement of block("12_emergency_sweeper.up.sql")) await em.execute(statement);
        await em.execute("SELECT set_config('app.bypass_rls', 'on', true)");
        rows = await em.execute(
          `SELECT broadcast_id::text AS broadcast, user_id::text AS "user", notified_at IS NOT NULL AS notified
             FROM emergency_recipients WHERE broadcast_id = ANY(?::uuid[]) ORDER BY broadcast_id, user_id`,
          [`{${[partial, full, unsent, inflight].join(",")}}`],
        );
        asked = await em.execute(
          `SELECT id::text AS broadcast, handoff_requested_at = sent_at AS asked
             FROM emergency_broadcasts WHERE id = ANY(?::uuid[]) ORDER BY id`,
          [`{${[partial, full, unsent, inflight].join(",")}}`],
        );
        throw ROLLBACK;
      })
      .catch((e: unknown) => {
        if (e !== ROLLBACK) throw e;
      });
    const of = (b: string) => rows.filter((r) => r.broadcast === b).map((r) => r.notified);
    expect(of(partial)).toEqual([true, false, false]);
    expect(of(full)).toEqual([true, true, true]);
    expect(of(unsent)).toEqual([false, false, false]);
    expect(of(inflight)).toEqual([true, false, false]);
    // Only the alert mid-send at deploy is left for the sweeper; the two-day-old ones are not.
    const wasAsked = (b: string) => asked.find((r) => r.broadcast === b)?.asked ?? null;
    expect(wasAsked(inflight)).toBe(true);
    expect(wasAsked(partial)).toBeNull();
    expect(wasAsked(full)).toBeNull();
    expect(wasAsked(unsent)).toBeNull();
  });
});
