// node --test tools/scripts/restore-check/compare.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import { declaredDatabases, diffDigests, toDigest, uriFor } from "./compare.mjs";

const rows = (over = {}) =>
  toDigest([
    { check: "role", subject: "sees_all_rows", value: over.sees ?? "true" },
    { check: "schema", subject: "public_tables", value: over.tables ?? "3" },
    { check: "rls", subject: "tenant_tables_without_enforced_rls", value: over.rls ?? "1" },
    { check: "migrations", subject: "schema_migrations", value: over.mig ?? "12 dirty=false" },
    { check: "rows", subject: "athletes", value: over.athletes ?? "40" },
    { check: "rows", subject: "schema_migrations", value: "1" },
    ...(over.extra ?? []),
  ]);

test("uriFor fills {db} and refuses a template without it", () => {
  assert.equal(uriFor("postgres://h:5432/{db}?x=1", "people"), "postgres://h:5432/people?x=1");
  assert.throws(() => uriFor("postgres://h:5432/people", "people"), /\{db\}/);
  assert.throws(() => uriFor(undefined, "people"), /\{db\}/);
});

test("toDigest rejects a row it does not know", () => {
  assert.throws(() => toDigest([{ check: "other", subject: "x", value: "1" }]), /unexpected/);
});

test("identical digests match", () => {
  assert.deepEqual(diffDigests(rows(), rows()), { blocked: [], structural: [], rowDiffs: [] });
});

test("a role that cannot see every row blocks the comparison, on either side", () => {
  assert.equal(diffDigests(rows({ sees: "false" }), rows()).blocked.length, 1);
  assert.equal(diffDigests(rows(), rows({ sees: "false" })).blocked.length, 1);
  assert.equal(diffDigests(rows({ sees: "false" }), rows({ sees: "false" })).blocked.length, 2);
});

test("schema, RLS and migration differences are structural", () => {
  const d = diffDigests(rows(), rows({ tables: "2", rls: "4", mig: "11 dirty=false" }));
  assert.equal(d.structural.length, 3);
  assert.match(d.structural.join("\n"), /public_tables: source 3, target 2/);
  assert.match(d.structural.join("\n"), /tenant_tables_without_enforced_rls: source 1, target 4/);
  assert.match(
    d.structural.join("\n"),
    /schema_migrations: source 12 dirty=false, target 11 dirty=false/,
  );
});

test("row-count differences and tables missing on one side are listed per table", () => {
  const d = diffDigests(
    rows({ extra: [{ check: "rows", subject: "only_source", value: "2" }] }),
    rows({ athletes: "38" }),
  );
  assert.deepEqual(d.rowDiffs, [
    { table: "athletes", source: "40", target: "38" },
    { table: "only_source", source: "2", target: null },
  ]);
});

test("declaredDatabases finds the service databases", () => {
  const dbs = declaredDatabases();
  assert.ok(dbs.length >= 30);
  for (const name of ["people", "safety", "medical", "finance", "tenancy"])
    assert.ok(dbs.includes(name), name);
});
