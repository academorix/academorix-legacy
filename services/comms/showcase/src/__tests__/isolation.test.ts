import {
  fromPublicId,
  newPublicId,
  pgArrayLiteral,
  toPublicId,
  withGlobal,
  withTenant,
} from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import { getOrm } from "../database/orm";

/*
 * Tenant isolation of every Showcase table (security-tenancy-isolation-test): academy B can't
 * list, read, change or delete academy A's pieces, pictures, renders, outputs or what an output
 * carries; an unwrapped query sees nothing (RLS fails closed); the worker's claim answers ids
 * only, takes a job once and keeps to the per-academy limit; the live-render index refuses a
 * double press; a piece showing someone can't also say "no athletes shown".
 */
const A = newPublicId("tenant");
const B = newPublicId("tenant");
let orm: MikroORM;

const u = (kind: "showcasePiece" | "showcaseJob" | "showcaseOutput" | "file" | "showcaseSource") =>
  fromPublicId(kind, newPublicId(kind));

async function insertPiece(tenantId: string, opts: { athletes?: string[]; none?: boolean } = {}) {
  const id = u("showcasePiece");
  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO pieces (id, tenant_id, kind, layout, title, formats, languages, destinations,
         athlete_ids, no_athletes_confirmed, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, 'collage', 'four_squares', 'U12 Girls', ARRAY['collage'],
         ARRAY['en'], ARRAY['community'], ?::text[], ?, now(), now())`,
      [
        id,
        fromPublicId("tenant", tenantId),
        pgArrayLiteral(opts.athletes ?? []),
        opts.none ?? false,
      ],
    ),
  );
  return id;
}

async function insertJob(tenantId: string, pieceId: string, language = "en") {
  const id = u("showcaseJob");
  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO render_jobs (id, tenant_id, piece_id, format, language, state, spec, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'collage', ?, 'queued', '{}'::jsonb, now(), now())`,
      [id, fromPublicId("tenant", tenantId), pieceId, language],
    ),
  );
  return id;
}

const countIn = (tenantId: string, table: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${table}`);
    return r?.n ?? -1;
  });

beforeAll(async () => {
  orm = await getOrm();
});

describe("showcase isolation", () => {
  it("an academy sees only its own pieces, pictures, renders and outputs", async () => {
    const piece = await insertPiece(A);
    await withTenant(orm, { tenantID: A }, async (em) => {
      await em.execute(
        `INSERT INTO piece_sources (id, tenant_id, piece_id, file_id, purpose, owner_id, position, added_at)
         VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'community_media', 'cpo_x', 0, now())`,
        [u("showcaseSource"), fromPublicId("tenant", A), piece, u("file")],
      );
      const out = u("showcaseOutput");
      await em.execute(
        `INSERT INTO outputs (id, tenant_id, piece_id, format, language, mime, size_bytes,
           athlete_count, no_athletes_confirmed, created_at, updated_at)
         VALUES (?::uuid, ?::uuid, ?::uuid, 'collage', 'en', 'image/png', 10, 1, false, now(), now())`,
        [out, fromPublicId("tenant", A), piece],
      );
      await em.execute(
        `INSERT INTO showcase_output_sources (id, tenant_id, output_id, kind, ref_id)
         VALUES (gen_random_uuid(), ?::uuid, ?::uuid, 'athlete', 'ath_x')`,
        [fromPublicId("tenant", A), out],
      );
    });
    await insertJob(A, piece);
    for (const t of [
      "pieces",
      "piece_sources",
      "render_jobs",
      "outputs",
      "showcase_output_sources",
    ]) {
      expect([t, await countIn(B, t)]).toEqual([t, 0]);
      expect((await countIn(A, t)) > 0).toBe(true);
    }
  });

  it("academy B can't change or delete academy A's piece", async () => {
    const piece = await insertPiece(A);
    const changed = await withTenant(orm, { tenantID: B }, async (em) => {
      const r = await em.execute<{ n: number }[]>(
        `WITH d AS (UPDATE pieces SET title = 'x' WHERE id = ?::uuid RETURNING 1)
         SELECT count(*)::int AS n FROM d`,
        [piece],
      );
      const g = await em.execute<{ n: number }[]>(
        `WITH d AS (DELETE FROM pieces WHERE id = ?::uuid RETURNING 1) SELECT count(*)::int AS n FROM d`,
        [piece],
      );
      return (r[0]?.n ?? 0) + (g[0]?.n ?? 0);
    });
    expect(changed).toBe(0);
  });

  it("a row can't be written into another academy", async () => {
    await expect(
      withTenant(orm, { tenantID: B }, (em) =>
        em.execute(
          `INSERT INTO pieces (id, tenant_id, kind, layout, title, formats, languages, destinations,
             created_at, updated_at)
           VALUES (?::uuid, ?::uuid, 'collage', 'four_squares', 'x', ARRAY['collage'], ARRAY['en'],
             ARRAY['community'], now(), now())`,
          [u("showcasePiece"), fromPublicId("tenant", A)],
        ),
      ),
    ).rejects.toThrow();
  });

  it("an unwrapped query sees nothing (RLS fails closed)", async () => {
    const n = await withGlobal(orm, async (em) => {
      const [r] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM pieces`);
      return r?.n ?? -1;
    });
    expect(n).toBe(0);
  });

  it("a piece showing someone can't say 'no athletes shown'", async () => {
    await expect(insertPiece(A, { athletes: ["ath_x"], none: true })).rejects.toThrow();
  });

  it("one live render per piece, format and language", async () => {
    const piece = await insertPiece(A);
    await insertJob(A, piece);
    await expect(insertJob(A, piece)).rejects.toThrow();
    await insertJob(A, piece, "ar");
  });

  it("the claim takes a job once, answers ids only and keeps to the per-academy limit", async () => {
    const C = newPublicId("tenant");
    const piece = await insertPiece(C);
    const first = await insertJob(C, piece, "en");
    await insertJob(C, piece, "ar");
    const claim = () =>
      withGlobal(orm, (em) =>
        em.execute<{ out_tenant: string; out_job: string }[]>(
          `SELECT out_tenant, out_job FROM showcase_claim_job(1)`,
        ),
      );
    // Drain whatever other tests queued until this academy's first job is taken.
    let taken: { out_tenant: string; out_job: string } | undefined;
    for (let i = 0; i < 50 && !taken; i++) {
      const r = await claim();
      if (r.length === 0) break;
      expect(Object.keys(r[0] ?? {}).sort()).toEqual(["out_job", "out_tenant"]);
      if (toPublicId("tenant", r[0]?.out_tenant ?? "") === C) taken = r[0];
    }
    expect(taken?.out_job).toBe(first);
    // With one rendering, the limit of 1 holds the academy's second job back.
    const more = await claim();
    expect(more.map((r) => toPublicId("tenant", r.out_tenant))).not.toContain(C);
  });
});
