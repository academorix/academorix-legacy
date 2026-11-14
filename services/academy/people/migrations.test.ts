import { readFileSync } from "node:fs";
import { join } from "node:path";
import { withGlobal } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "./orm";
import { buildTestWorld, draft } from "./testing";

const TENANT_TABLES = [
  "athletes",
  "athlete_status_changes",
  "guardians",
  "guardian_links",
  "athlete_documents",
  "enrollments",
  "transfers",
  "team_refs",
  "trial_sessions",
  "leads",
  "lead_activities",
  "trial_bookings",
  "registrations",
  "waitlist_entries",
  "offers",
  "tenant_roots",
  "trial_slots",
  "trial_candidates",
  "family_invites",
  "guest_visits",
];

/**
 * Global by design, ids only: tenant ids + due times for the scheduled sweep, and the invite
 * inbox (which academy holds an invite for which user, spec 052).
 */
const GLOBAL_TABLES = ["family_invite_inbox", "sweep_schedule"];

describe("people migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    for (const t of TENANT_TABLES)
      expect({ t, ...s.get(t) }).toMatchObject({
        t,
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
  });

  it("the tables without RLS are exactly the global-by-design list", async () => {
    const s = await rlsState(await getOrm());
    expect([...s.values()].filter((t) => !t.enabled).map((t) => t.table)).toEqual(GLOBAL_TABLES);
    expect([...s.keys()].sort()).toEqual([...TENANT_TABLES, ...GLOBAL_TABLES].sort());
  });

  it("history tables are append-only", async () => {
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ tgname: string }[]>(
        "SELECT tgname FROM pg_trigger WHERE tgname IN ('athlete_status_changes_no_update', 'lead_activities_no_update')",
      );
    expect(rows.map((r) => r.tgname).sort()).toEqual([
      "athlete_status_changes_no_update",
      "lead_activities_no_update",
    ]);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});

/*
 * Migration 18 over EXISTING athletes. The test database is built by applying every migration to
 * an empty schema, so this puts the schema back to the migration-17 state inside one transaction
 * (drops the column, index and function of 18, reinstalls 17's trigger function), runs the real
 * file `18_athlete_facts_published.up.sql` over the athletes the other tests created, asserts,
 * and rolls everything back. It proves: with 17's trigger installed first the backfill must not
 * raise any facts_seq, every row ends with facts_published_seq = facts_seq, and nothing is owed.
 * It does not prove: the real migration runner's connection handling (the file's own
 * `set_config('app.bypass_rls', ..., false)` is session level there), nor a table with millions
 * of rows. The ACCESS EXCLUSIVE lock on `athletes` is held for the few milliseconds of the test.
 */
describe("migration 18 over existing athletes", () => {
  it("leaves every existing athlete published, none owed, and no seq raised", async () => {
    const W = await buildTestWorld("mig18");
    for (let i = 0; i < 2; i++)
      await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
    const file = readFileSync(
      join(__dirname, "migrations", "18_athlete_facts_published.up.sql"),
      "utf8",
    );
    const rollback = new Error("rollback");
    let seen:
      | { before: Map<string, string>; after: Map<string, string>; behind: number; owed: number }
      | undefined;
    await withGlobal(await getOrm(), async (em) => {
      const conn = em.getConnection();
      await conn.execute(`SELECT set_config('app.bypass_rls', 'on', true)`);
      const snap = async () =>
        new Map(
          (
            (await conn.execute(`SELECT id, facts_seq::text AS s FROM athletes`)) as {
              id: string;
              s: string;
            }[]
          ).map((r) => [r.id, r.s]),
        );
      const before = await snap();
      await conn.execute(`
        DROP FUNCTION athletes_owing_facts_tenants(integer);
        DROP INDEX athletes_facts_owed_idx;
        ALTER TABLE athletes DROP COLUMN facts_published_seq;
        CREATE OR REPLACE FUNCTION athletes_facts_seq_bump() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.facts_seq IS NOT DISTINCT FROM OLD.facts_seq THEN
            NEW.facts_seq := OLD.facts_seq + 1;
          END IF;
          RETURN NEW;
        END $$;`);
      await conn.execute(file);
      const after = await snap();
      const behind = (
        (await conn.execute(
          `SELECT count(*)::int AS n FROM athletes WHERE facts_published_seq <> facts_seq`,
        )) as { n: number }[]
      )[0]!.n;
      const owed = (
        (await conn.execute(
          `SELECT count(*)::int AS n FROM athletes_owing_facts_tenants(1000)`,
        )) as { n: number }[]
      )[0]!.n;
      seen = { before, after, behind, owed };
      throw rollback;
    }).catch((e) => {
      if (e !== rollback) throw e;
    });
    expect(seen!.before.size).toBeGreaterThanOrEqual(2);
    expect(seen!.after).toEqual(seen!.before);
    expect(seen!.behind).toBe(0);
    expect(seen!.owed).toBe(0);
  });
});
