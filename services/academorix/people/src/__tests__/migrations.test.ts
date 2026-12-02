/**
 * people's schema checks (Encore suite, run on ci-box): every tenant-owned table, the put-back
 * outbox of ACA-1912 included, has RLS ENABLE + FORCE with a tenant policy; the only tables
 * without RLS are the global-by-design ones; history tables stay append-only.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { withGlobal } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";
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
  // queued jobs' input (ACA-2467, migration 21)
  "job_inputs",
  // ACA-2584 (migration 22): the Consent Centre mirror and the once-per-academy hand-over marker
  "athlete_consents",
  "consent_legacy_exports",
  // what an athlete import created, for its undo (ACA-688, migration 23)
  "import_batches",
  // the 18th-birthday handover job's record (ACA-2775, migration 28)
  "athlete_handovers",
  // the registration kit put-back outbox (ACA-1912, migration 25)
  "registration_kit_outbox",
  // a guardian's return hold after their access ended (ACA-2769 b1, migration 32; the address key
  // of an account deletion's hold, c1 + k1, migration 33). No scope_path, so not in SCOPED_TABLES;
  // tenant erasure finds it by its RLS + tenant_id (lib/tenant-erasure.ts).
  "guardian_return_holds",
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
 * an empty schema, and the test role does not own `athletes` (so it cannot put the real table back
 * to the migration-17 state). So the test copies the athletes the other tests created into a TEMP
 * table, drops the column 18 adds, installs migration 17's trigger function on it, and runs the
 * real file `18_athlete_facts_published.up.sql` over that copy with only the object names swapped
 * (`athletes` -> the temp table, the two functions and the index -> temp-schema names). It proves:
 * with 17's trigger installed, the file's backfill raises no facts_seq, every existing row ends
 * with facts_published_seq = facts_seq, and the owing-tenants function finds nothing. It does not
 * prove: the real table's RLS policies and owner (the file's `set_config('app.bypass_rls', ...)`
 * is exercised but the temp table has no policy), the migration runner's connection handling, nor
 * a very large table.
 */
describe("migration 18 over existing athletes", () => {
  it("leaves every existing athlete published, none owed, and no seq raised", async () => {
    const W = await buildTestWorld("mig18");
    for (let i = 0; i < 2; i++)
      await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
    const file = readFileSync(
      join(__dirname, "../database/migrations", "18_athlete_facts_published.up.sql"),
      "utf8",
    )
      .replaceAll("athletes_facts_seq_bump", "pg_temp.probe_bump")
      .replaceAll("athletes_owing_facts_tenants", "pg_temp.probe_owing")
      .replaceAll("athletes_facts_owed_idx", "probe_owed_idx")
      .replace(/\bathletes\b/g, "mig_probe");
    const rollback = new Error("rollback");
    let seen:
      | { before: Map<string, string>; after: Map<string, string>; behind: number; owed: number }
      | undefined;
    await withGlobal(await getOrm(), async (em) => {
      const conn = em;
      await conn.execute(`SELECT set_config('app.bypass_rls', 'on', true)`);
      await conn.execute(`
        CREATE TEMP TABLE mig_probe AS SELECT * FROM athletes;
        ALTER TABLE mig_probe DROP COLUMN facts_published_seq;
        CREATE FUNCTION pg_temp.probe_bump() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.facts_seq IS NOT DISTINCT FROM OLD.facts_seq THEN
            NEW.facts_seq := OLD.facts_seq + 1;
          END IF;
          RETURN NEW;
        END $$;
        CREATE TRIGGER probe_bump BEFORE UPDATE ON mig_probe
          FOR EACH ROW EXECUTE FUNCTION pg_temp.probe_bump();`);
      const snap = async () =>
        new Map(
          (
            (await conn.execute(`SELECT id, facts_seq::text AS s FROM mig_probe`)) as {
              id: string;
              s: string;
            }[]
          ).map((r) => [r.id, r.s]),
        );
      const before = await snap();
      await conn.execute(file);
      const after = await snap();
      const behind = (
        (await conn.execute(
          `SELECT count(*)::int AS n FROM mig_probe WHERE facts_published_seq <> facts_seq`,
        )) as { n: number }[]
      )[0]!.n;
      const owed = (
        (await conn.execute(`SELECT count(*)::int AS n FROM pg_temp.probe_owing(1000)`)) as {
          n: number;
        }[]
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

  it("would have left every athlete owed with the trigger function left as it was (the bug)", async () => {
    // The same copy and backfill WITHOUT replacing the trigger function first: every row's seq
    // is raised and every athlete ends up owed. This is what the file's ordering prevents.
    const rollback = new Error("rollback");
    let owedCount = -1;
    let rows = -1;
    await withGlobal(await getOrm(), async (em) => {
      const conn = em;
      await conn.execute(`SELECT set_config('app.bypass_rls', 'on', true)`);
      await conn.execute(`
        CREATE TEMP TABLE mig_probe AS SELECT * FROM athletes;
        ALTER TABLE mig_probe DROP COLUMN facts_published_seq;
        ALTER TABLE mig_probe ADD COLUMN facts_published_seq bigint NOT NULL DEFAULT 0;
        CREATE FUNCTION pg_temp.probe_bump() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.facts_seq IS NOT DISTINCT FROM OLD.facts_seq THEN
            NEW.facts_seq := OLD.facts_seq + 1;
          END IF;
          RETURN NEW;
        END $$;
        CREATE TRIGGER probe_bump BEFORE UPDATE ON mig_probe
          FOR EACH ROW EXECUTE FUNCTION pg_temp.probe_bump();
        UPDATE mig_probe SET facts_published_seq = facts_seq;`);
      const r = (await conn.execute(
        `SELECT count(*)::int AS total, count(*) FILTER (WHERE facts_seq > facts_published_seq)::int AS owed FROM mig_probe`,
      )) as { total: number; owed: number }[];
      rows = r[0]!.total;
      owedCount = r[0]!.owed;
      throw rollback;
    }).catch((e) => {
      if (e !== rollback) throw e;
    });
    expect(rows).toBeGreaterThanOrEqual(1);
    expect(owedCount).toBe(rows);
  });
});
