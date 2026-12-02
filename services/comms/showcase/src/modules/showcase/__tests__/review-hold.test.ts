import { fromPublicId, newPublicId, pgArrayLiteral, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import { getOrm } from "../../../database/orm";
import { retentionFor } from "../services/retention";

/*
 * The review hold (spec 059 requirement 6.6, spec 055 CD-19), in the database and in retention: a
 * taken-down output under an open review is kept, hidden, however old, and goes 30 days after the
 * review closes; the database refuses a hold on an output that is not taken down; the two
 * hand-off kinds the hold uses are accepted, one open of each at a time; another academy can't
 * lift a hold. Written for the Encore suite (not run on the build box).
 */
const DAY = 86_400_000;
let orm: MikroORM;

interface OutputOver {
  state?: "ready" | "taken_down";
  takenDownAt?: Date | null;
  heldAt?: Date | null;
  closedAt?: Date | null;
}

async function insertOutput(tenantId: string, over: OutputOver = {}) {
  const id = fromPublicId("showcaseOutput", newPublicId("showcaseOutput"));
  const state = over.state ?? "taken_down";
  const takenDownAt = state === "taken_down" ? (over.takenDownAt ?? new Date()) : null;
  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO outputs (id, tenant_id, format, language, mime, size_bytes, state, athlete_count,
         no_athletes_confirmed, takedown_reason, taken_down_at, review_held_at, review_closed_at,
         created_at, updated_at)
       VALUES (?::uuid, ?::uuid, 'collage', 'en', 'image/png', 10, ?, 0, true, ?, ?, ?, ?, now(), now())`,
      [
        id,
        fromPublicId("tenant", tenantId),
        state,
        state === "taken_down" ? "post_removed" : null,
        takenDownAt,
        over.heldAt ?? null,
        over.closedAt ?? null,
      ],
    ),
  );
  return id;
}

const remaining = (tenantId: string, ids: readonly string[]) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const rows = await em.execute<{ id: string }[]>(
      `SELECT id::text AS id FROM outputs WHERE id = ANY(?::uuid[])`,
      [pgArrayLiteral(ids)],
    );
    return rows.map((r) => r.id).sort();
  });

const insertHandoff = (tenantId: string, outputId: string, kind: string) =>
  withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO handoffs (id, tenant_id, output_id, kind, attempts, next_at, created_at)
       VALUES (gen_random_uuid(), ?::uuid, ?::uuid, ?, 0, now(), now())`,
      [fromPublicId("tenant", tenantId), outputId, kind],
    ),
  );

beforeAll(async () => {
  orm = await getOrm();
});

describe("showcase review hold", () => {
  it("the database refuses a hold on an output that is not taken down", async () => {
    const A = newPublicId("tenant");
    await expect(insertOutput(A, { state: "ready", heldAt: new Date() })).rejects.toThrow();
  });

  it("retention keeps a held output's row however old", async () => {
    const A = newPublicId("tenant");
    const old = new Date(Date.now() - 400 * DAY);
    const held = await insertOutput(A, {
      takenDownAt: old,
      heldAt: new Date(Date.now() - 300 * DAY),
    });
    await retentionFor(A);
    expect(await remaining(A, [held])).toEqual([held]);
  });

  it("retention runs the 30 days from the close once released, and from the take-down if never held", async () => {
    const A = newPublicId("tenant");
    const now = new Date();
    const old = new Date(now.getTime() - 400 * DAY);
    const closed29 = await insertOutput(A, {
      takenDownAt: old,
      closedAt: new Date(now.getTime() - 29 * DAY),
    });
    const closed31 = await insertOutput(A, {
      takenDownAt: old,
      closedAt: new Date(now.getTime() - 31 * DAY),
    });
    const plain29 = await insertOutput(A, { takenDownAt: new Date(now.getTime() - 29 * DAY) });
    const plain31 = await insertOutput(A, { takenDownAt: new Date(now.getTime() - 31 * DAY) });
    await retentionFor(A, now);
    expect(await remaining(A, [closed29, closed31, plain29, plain31])).toEqual(
      [closed29, plain29].sort(),
    );
  });

  it("accepts the hold and release hand-offs, one open of each kind per output", async () => {
    const A = newPublicId("tenant");
    const out = await insertOutput(A);
    await insertHandoff(A, out, "files_hold");
    await insertHandoff(A, out, "files_release");
    await expect(insertHandoff(A, out, "files_hold")).rejects.toThrow();
    await expect(insertHandoff(A, out, "files_unknown")).rejects.toThrow();
  });

  it("another academy can't lift or change a hold", async () => {
    const A = newPublicId("tenant");
    const B = newPublicId("tenant");
    const held = await insertOutput(A, { heldAt: new Date() });
    const changed = await withTenant(orm, { tenantID: B }, async (em) => {
      const r = await em.execute<{ n: number }[]>(
        `WITH d AS (UPDATE outputs SET review_held_at = NULL, review_closed_at = now()
                     WHERE id = ?::uuid RETURNING 1)
         SELECT count(*)::int AS n FROM d`,
        [held],
      );
      return r[0]?.n ?? 0;
    });
    expect(changed).toBe(0);
    const [still] = await withTenant(orm, { tenantID: A }, (em) =>
      em.execute<{ held: boolean }[]>(
        `SELECT review_held_at IS NOT NULL AS held FROM outputs WHERE id = ?::uuid`,
        [held],
      ),
    );
    expect(still?.held).toBe(true);
  });
});
