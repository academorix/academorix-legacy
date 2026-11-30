import { describe, expect, it } from "vitest";

import {
  DATA_MIGRATION_ALLOWLIST,
  dataWriteViolations,
  insertTargets,
} from "../functions/migration-data-guard.function";

/*
 * The config "no migration inserts data" guard against fixture migrations: SQL text held here
 * under made-up file names, never a real migration file. `migrations.test.ts` runs the same guard
 * on the real files.
 */

const ALLOWED = "3_owner_all_on_2026_11_28.up.sql";

/** A config migration that writes no data: schema only. */
const SCHEMA_ONLY = `
  -- INSERT INTO flag_overrides_global named in a comment does not count
  CREATE TABLE example (key text PRIMARY KEY, value jsonb NOT NULL);
  CREATE TRIGGER example_no_truncate BEFORE TRUNCATE ON example
    FOR EACH STATEMENT EXECUTE FUNCTION override_history_append_only();
`;

/** Inserts into the two tables the allow-listed file may write. */
const OVERRIDES_AND_HISTORY = `
  WITH created AS (
    INSERT INTO flag_overrides_global (key, value, updated_by, updated_at)
    VALUES ('messages', 'true'::jsonb, '00000000-0000-0000-0000-000000000000'::uuid, now())
    ON CONFLICT (key) DO NOTHING
    RETURNING key, value
  )
  INSERT INTO override_history (id, layer, subject, key, before, after, reason, actor, at)
  SELECT gen_random_uuid(), 'global', NULL, key, NULL, value, 'fixture',
         '00000000-0000-0000-0000-000000000000'::uuid, now() FROM created;
`;

/** One statement per kind of data write other than an INSERT. */
const OTHER_WRITES: readonly (readonly [string, string])[] = [
  ["UPDATE", "UPDATE flag_overrides_global SET value = 'true'::jsonb;"],
  ["DELETE", "DELETE FROM flag_overrides_global;"],
  ["TRUNCATE", "TRUNCATE flag_overrides_global;"],
  ["COPY", "COPY flag_overrides_global FROM STDIN;"],
  ["MERGE", "MERGE INTO flag_overrides_global g USING x ON true WHEN MATCHED THEN DO NOTHING;"],
  [
    "DO UPDATE",
    "INSERT INTO flag_overrides_global VALUES ('messages', 'true'::jsonb, gen_random_uuid(), now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;",
  ],
];

describe("config migration data guard", () => {
  it("allow-lists exactly one file, by its exact name, for the global overrides and their history", () => {
    expect([...DATA_MIGRATION_ALLOWLIST.keys()]).toEqual([ALLOWED]);
    expect(DATA_MIGRATION_ALLOWLIST.get(ALLOWED)).toEqual([
      "flag_overrides_global",
      "override_history",
    ]);
  });

  it("passes a migration that writes no data, whatever its name", () => {
    expect(dataWriteViolations("4_example.up.sql", SCHEMA_ONLY)).toEqual([]);
    expect(dataWriteViolations(ALLOWED, SCHEMA_ONLY)).toEqual([]);
  });

  it("passes the allow-listed file inserting only into its two tables", () => {
    expect(dataWriteViolations(ALLOWED, OVERRIDES_AND_HISTORY)).toEqual([]);
  });

  it("fails a fixture migration that inserts and is not on the list", () => {
    expect(dataWriteViolations("4_seed_flags.up.sql", OVERRIDES_AND_HISTORY)).toEqual([
      "4_seed_flags.up.sql: INSERT INTO flag_overrides_global (not on the allow-list)",
      "4_seed_flags.up.sql: INSERT INTO override_history (not on the allow-list)",
    ]);
    const one =
      "INSERT INTO release_policies VALUES ('ios', '1.0.0', '1.0.0', NULL, gen_random_uuid(), now());";
    expect(dataWriteViolations("4_seed_policy.up.sql", one)).toHaveLength(1);
  });

  it("matches the file name exactly: a near miss of the allowed name is not on the list", () => {
    for (const near of [
      "3_owner_all_on_2026_11_28",
      "4_owner_all_on_2026_11_28.up.sql",
      "3_owner_all_on_2026_11_28_v2.up.sql",
      "03_owner_all_on_2026_11_28.up.sql",
      "3_Owner_All_On_2026_11_28.up.sql",
      "migrations/3_owner_all_on_2026_11_28.up.sql",
    ])
      expect([near, dataWriteViolations(near, OVERRIDES_AND_HISTORY).length]).toEqual([near, 2]);
  });

  it("fails the allow-listed file when it inserts into any other table", () => {
    const other = `${OVERRIDES_AND_HISTORY}
      INSERT INTO flag_overrides_tenant (tenant_id, key, value, updated_by, updated_at)
      VALUES (gen_random_uuid(), 'messages', 'false'::jsonb, gen_random_uuid(), now());`;
    expect(dataWriteViolations(ALLOWED, other)).toEqual([
      `${ALLOWED}: INSERT INTO flag_overrides_tenant (not an allowed table)`,
    ]);
    for (const table of [
      "release_policies",
      "platform_status",
      "flag_overrides_user",
      "public.override_history",
    ])
      expect([table, dataWriteViolations(ALLOWED, `insert into ${table} select 1;`)]).toEqual([
        table,
        [`${ALLOWED}: INSERT INTO ${table} (not an allowed table)`],
      ]);
  });

  it("fails any migration, the allow-listed one included, that updates, deletes, truncates, copies or merges", () => {
    for (const [name, sql] of OTHER_WRITES) {
      expect(dataWriteViolations(ALLOWED, sql)).toContain(`${ALLOWED}: ${name} writes data`);
      expect(dataWriteViolations("4_example.up.sql", sql)).toContain(
        `4_example.up.sql: ${name} writes data`,
      );
    }
  });

  it("reads a quoted or lower-case target, and never one named in a comment", () => {
    expect(
      insertTargets(`insert into "Override_History" select 1; -- INSERT INTO platform_status`),
    ).toEqual(["override_history"]);
    expect(insertTargets(`/* INSERT INTO platform_status */ SELECT 1;`)).toEqual([]);
  });
});
