import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  compare,
  encoreDatabases,
  pgEnv,
  SAMPLE_EXACT,
} from "../../src/core/scripts/deploy/restore-check.script.mjs";

const src = { iam: { migration: 4, tables: { "public.grants": 10, "public.big": 100_000 } } };

test("identical snapshots match", () => {
  assert.deepEqual(compare(src, structuredClone(src)), []);
});

test("small tables must match exactly, large within 1%", () => {
  const got = { iam: { migration: 4, tables: { "public.grants": 9, "public.big": 100_900 } } };
  assert.deepEqual(compare(src, got), [`iam.public.grants: 9 rows != 10`]);
  got.iam.tables["public.big"] = 101_001;
  assert.equal(compare(src, got).length, 2);
  assert.ok(SAMPLE_EXACT > 10);
});

test("missing database, table and migration drift are reported", () => {
  assert.deepEqual(compare(src, {}), ["iam: database missing"]);
  assert.deepEqual(compare(src, { iam: { migration: 3, tables: { "public.big": 100_000 } } }), [
    "iam: migration 3 != 4",
    "iam.public.grants: table missing",
  ]);
});

test("pgEnv splits the URL and targets the named database", () => {
  const env = pgEnv("postgresql://u%40x:p%2Fw@h.example:6543/main?sslmode=verify-full", "medical");
  assert.deepEqual(env, {
    PGHOST: "h.example",
    PGPORT: "6543",
    PGUSER: "u@x",
    PGPASSWORD: "p/w",
    PGDATABASE: "medical",
    PGSSLMODE: "verify-full",
  });
});

test("database names come from the declarations under services/", () => {
  const dbs = encoreDatabases(fileURLToPath(new URL("../../../../..", import.meta.url)));
  assert.ok(dbs.includes("medical") && dbs.includes("iam"));
});
