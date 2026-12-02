import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import { getOrm } from "../database/orm";
import { eraseMemberIn } from "../modules/mediaday/listeners/member-erasure.listener";

/*
 * Tenant isolation of the Media day set-up tables (ACA-867 slice 1, migration 4;
 * security-tenancy-isolation-test). No endpoint exists yet (flag `mediaday` off), so the proof is at
 * the table: academy B can't list, read, change or delete academy A's look, sets, members,
 * reference photos, asks or acceptances; a row can't be written into another academy; an unwrapped
 * query sees nothing (RLS fails closed). Plus the schema rules the shape relies on: one look in use,
 * one live set per team, one active reference photo, one ask per athlete ever, and the append-only
 * processing acceptance (only account erasure may clear its author).
 */
const A = newPublicId("tenant");
const B = newPublicId("tenant");
const STAFF = newPublicId("user");
let orm: MikroORM;

const TABLES = [
  "look_versions",
  "team_sets",
  "set_members",
  "reference_photos",
  "ai_portrait_asks",
  "processing_acceptances",
] as const;

const u = (
  kind:
    | "mediadayLook"
    | "mediadaySet"
    | "mediadaySetMember"
    | "mediadayReferencePhoto"
    | "mediadayAsk"
    | "mediadayProcessingAcceptance"
    | "athlete"
    | "team"
    | "file"
    | "user",
) => fromPublicId(kind, newPublicId(kind));

const tid = (tenantId: string) => fromPublicId("tenant", tenantId);

async function insertLook(em: EntityManager, tenantId: string, version: number, status: string) {
  const id = u("mediadayLook");
  await em.execute(
    `INSERT INTO look_versions (id, tenant_id, version, studio_look, pose, min_age, crest_file_id,
       crest_check, status, created_by, created_at)
     VALUES (?::uuid, ?::uuid, ?, 'glow', 'arms_crossed', 8, ?::uuid, 'sharp', ?, ?::uuid, now())`,
    [id, tid(tenantId), version, u("file"), status, fromPublicId("user", STAFF)],
  );
  return id;
}

async function insertSet(em: EntityManager, tenantId: string, look: string, team: string) {
  const id = u("mediadaySet");
  await em.execute(
    `INSERT INTO team_sets (id, tenant_id, team_id, look_version_id, pose, status, started_by,
       created_at, updated_at)
     VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'arms_crossed', 'preparing', ?::uuid, now(), now())`,
    [id, tid(tenantId), team, look, fromPublicId("user", STAFF)],
  );
  return id;
}

/** One row in every set-up table of `tenantId`; returns the ids. */
async function seed(tenantId: string) {
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    const look = await insertLook(em, tenantId, 1, "in_use");
    const team = u("team");
    const set = await insertSet(em, tenantId, look, team);
    const athlete = u("athlete");
    const member = u("mediadaySetMember");
    await em.execute(
      `INSERT INTO set_members (id, tenant_id, set_id, athlete_id, tries, created_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 0, now())`,
      [member, tid(tenantId), set, athlete],
    );
    const photo = u("mediadayReferencePhoto");
    await em.execute(
      `INSERT INTO reference_photos (id, tenant_id, athlete_id, file_id, source, added_by, added_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'family', ?::uuid, now())`,
      [photo, tid(tenantId), athlete, u("file"), fromPublicId("user", STAFF)],
    );
    const ask = u("mediadayAsk");
    await em.execute(
      `INSERT INTO ai_portrait_asks (id, tenant_id, athlete_id, set_id, asked_by, asked_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?::uuid, now())`,
      [ask, tid(tenantId), athlete, set, fromPublicId("user", STAFF)],
    );
    const acceptance = u("mediadayProcessingAcceptance");
    await em.execute(
      `INSERT INTO processing_acceptances (id, tenant_id, accepted_by, accepted_at, text_version, region)
       VALUES (?::uuid, ?::uuid, ?::uuid, now(), '2026-12-02.1', 'uae')`,
      [acceptance, tid(tenantId), fromPublicId("user", STAFF)],
    );
    return { look, team, set, athlete, member, photo, ask, acceptance };
  });
}

const countIn = (tenantId: string, table: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${table}`);
    return r?.n ?? -1;
  });

let a: Awaited<ReturnType<typeof seed>>;

beforeAll(async () => {
  orm = await getOrm();
  a = await seed(A);
});

describe("mediaday set-up isolation", () => {
  it("academy B lists none of academy A's set-up rows; A sees its own", async () => {
    for (const t of TABLES) {
      expect([t, await countIn(B, t)]).toEqual([t, 0]);
      expect([t, (await countIn(A, t)) > 0]).toEqual([t, true]);
    }
  });

  it("academy B can't read, change or delete academy A's rows by id", async () => {
    const byId: Record<(typeof TABLES)[number], string> = {
      look_versions: a.look,
      team_sets: a.set,
      set_members: a.member,
      reference_photos: a.photo,
      ai_portrait_asks: a.ask,
      processing_acceptances: a.acceptance,
    };
    for (const t of TABLES) {
      const touched = await withTenant(orm, { tenantID: B }, async (em) => {
        const [read] = await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM ${t} WHERE id = ?::uuid`,
          [byId[t]],
        );
        const [upd] = await em.execute<{ n: number }[]>(
          `WITH d AS (UPDATE ${t} SET tenant_id = tenant_id WHERE id = ?::uuid RETURNING 1)
           SELECT count(*)::int AS n FROM d`,
          [byId[t]],
        );
        const [del] = await em.execute<{ n: number }[]>(
          `WITH d AS (DELETE FROM ${t} WHERE id = ?::uuid RETURNING 1) SELECT count(*)::int AS n FROM d`,
          [byId[t]],
        );
        return (read?.n ?? 0) + (upd?.n ?? 0) + (del?.n ?? 0);
      });
      expect([t, touched]).toEqual([t, 0]);
    }
    for (const t of TABLES) expect([t, (await countIn(A, t)) > 0]).toEqual([t, true]);
  });

  it("a row can't be written into another academy (the tenant comes from the session)", async () => {
    await expect(
      withTenant(orm, { tenantID: B }, (em) => insertLook(em, A, 99, "checking")),
    ).rejects.toThrow();
    await expect(
      withTenant(orm, { tenantID: B }, (em) =>
        em.execute(
          `INSERT INTO reference_photos (id, tenant_id, athlete_id, file_id, source, added_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'venue', now())`,
          [u("mediadayReferencePhoto"), tid(A), a.athlete, u("file")],
        ),
      ),
    ).rejects.toThrow();
  });

  it("an unwrapped query sees nothing (RLS fails closed)", async () => {
    for (const t of TABLES) {
      const n = await withGlobal(orm, async (em) => {
        const [r] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${t}`);
        return r?.n ?? -1;
      });
      expect([t, n]).toEqual([t, 0]);
    }
  });

  it("keeps one look in use, one live set per team, one active reference photo, one ask ever", async () => {
    await expect(
      withTenant(orm, { tenantID: A }, (em) => insertLook(em, A, 2, "in_use")),
    ).rejects.toThrow();
    await expect(
      withTenant(orm, { tenantID: A }, (em) => insertSet(em, A, a.look, a.team)),
    ).rejects.toThrow();
    await expect(
      withTenant(orm, { tenantID: A }, (em) =>
        em.execute(
          `INSERT INTO reference_photos (id, tenant_id, athlete_id, file_id, source, added_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'venue', now())`,
          [u("mediadayReferencePhoto"), tid(A), a.athlete, u("file")],
        ),
      ),
    ).rejects.toThrow();
    await expect(
      withTenant(orm, { tenantID: A }, (em) =>
        em.execute(
          `INSERT INTO ai_portrait_asks (id, tenant_id, athlete_id, asked_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, now())`,
          [u("mediadayAsk"), tid(A), a.athlete],
        ),
      ),
    ).rejects.toThrow();
  });

  it("refuses a minimum age under the floor and a processing region other than the UAE", async () => {
    await expect(
      withTenant(orm, { tenantID: A }, (em) =>
        em.execute(
          `INSERT INTO look_versions (id, tenant_id, version, studio_look, pose, min_age, status, created_at)
           VALUES (?::uuid, ?::uuid, 50, 'grey', 'hands_behind', 5, 'checking', now())`,
          [u("mediadayLook"), tid(A)],
        ),
      ),
    ).rejects.toThrow();
    await expect(
      withTenant(orm, { tenantID: A }, (em) =>
        em.execute(
          `INSERT INTO processing_acceptances (id, tenant_id, accepted_at, text_version, region)
           VALUES (?::uuid, ?::uuid, now(), '2026-12-02.1', 'eu')`,
          [u("mediadayProcessingAcceptance"), tid(A)],
        ),
      ),
    ).rejects.toThrow();
  });

  it("a processing acceptance is append-only; account erasure clears every set-up link once", async () => {
    await expect(
      withTenant(orm, { tenantID: A }, (em) =>
        em.execute(`UPDATE processing_acceptances SET text_version = 'x' WHERE id = ?::uuid`, [
          a.acceptance,
        ]),
      ),
    ).rejects.toThrow();
    await expect(
      withTenant(orm, { tenantID: A }, (em) =>
        em.execute(`DELETE FROM processing_acceptances WHERE id = ?::uuid`, [a.acceptance]),
      ),
    ).rejects.toThrow();
    const staff = fromPublicId("user", STAFF);
    const first = await withTenant(orm, { tenantID: A }, (em) => eraseMemberIn(em, staff));
    expect(first.setupCleared).toBe(5);
    const again = await withTenant(orm, { tenantID: A }, (em) => eraseMemberIn(em, staff));
    expect(again.setupCleared).toBe(0);
    expect(await countIn(A, "processing_acceptances")).toBe(1);
  });
});
