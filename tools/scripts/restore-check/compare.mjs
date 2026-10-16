#!/usr/bin/env node
// Restore check (backlog 1.1, docs/runbooks/database-restore.md): compares every database of a live
// environment with the same database on a restored copy. READ-ONLY on both sides.
//
//   RESTORE_SOURCE_URI='postgres://…/{db}' RESTORE_TARGET_URI='postgres://…/{db}' \
//     node tools/scripts/restore-check/compare.mjs [--allow-row-drift] [<database> …]
//
// `{db}` in each URI template is replaced by the database name (Encore keeps one database per service:
// activity, people, safety, …). With no names it checks every database declared in services/**/db.ts.
// Both roles must see every row (superuser or BYPASSRLS): every tenant table is ENABLE + FORCE row
// security, so any other role counts zero rows there and the comparison would be empty. Connection
// strings come from the environment and are never printed. Exit 0 = match, 1 = difference, 2 = cannot
// check.
//
// A restore to a point in time before the last writes is expected to have fewer rows than the source:
// pass --allow-row-drift to report row-count differences as notes and fail only on schema, migration
// version or RLS differences. Use it only when the runbook's "pick the restore point" step says so.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = join(here, "../../..");

/** Replace `{db}` in a connection-string template; a template without it is a mistake. */
export function uriFor(template, db) {
  if (!template || !template.includes("{db}"))
    throw new Error("connection template must contain {db}");
  return template.replaceAll("{db}", db);
}

/** Rows of restore-digest.sql into `{ role, schema, rls, migrations, rows }`. */
export function toDigest(rows) {
  const digest = { role: {}, schema: {}, rls: {}, migrations: {}, rows: {} };
  for (const r of rows) {
    if (!(r.check in digest)) throw new Error(`unexpected digest check '${r.check}'`);
    digest[r.check][r.subject] = r.value;
  }
  return digest;
}

/**
 * Compare two digests. Returns:
 *  - `blocked`: reasons the comparison proves nothing (a role that cannot see every row);
 *  - `structural`: schema, migration or RLS differences, always failures;
 *  - `rowDiffs`: `{ table, source, target }` per table whose count differs (`null` = table missing).
 */
export function diffDigests(source, target) {
  const blocked = [];
  for (const [label, d] of [
    ["source", source],
    ["target", target],
  ])
    if (d.role.sees_all_rows !== "true")
      blocked.push(`${label} role cannot see every row (needs superuser or BYPASSRLS)`);

  const structural = [];
  for (const [check, subject] of [
    ["schema", "public_tables"],
    ["rls", "tenant_tables_without_enforced_rls"],
    ["migrations", "schema_migrations"],
  ]) {
    const a = source[check][subject];
    const b = target[check][subject];
    if (a !== b) structural.push(`${subject}: source ${a ?? "none"}, target ${b ?? "none"}`);
  }

  const rowDiffs = [];
  for (const table of [
    ...new Set([...Object.keys(source.rows), ...Object.keys(target.rows)]),
  ].sort()) {
    const a = source.rows[table] ?? null;
    const b = target.rows[table] ?? null;
    if (a !== b) rowDiffs.push({ table, source: a, target: b });
  }
  return { blocked, structural, rowDiffs };
}

/** Database names declared by `new SQLDatabase("…")` under services/ (same discovery as rls-audit). */
export function declaredDatabases() {
  const services = join(root, "services");
  const dirs = (dir) => {
    try {
      return readdirSync(dir).map((d) => join(dir, d));
    } catch {
      return [];
    }
  };
  const names = dirs(services)
    .flatMap((g) => dirs(g))
    .map((d) => join(d, "db.ts"))
    .filter(existsSync)
    .flatMap((f) =>
      [...readFileSync(f, "utf8").matchAll(/SQLDatabase\("([a-z_-]+)"/g)].map((m) => m[1]),
    );
  return [...new Set(names)].sort();
}

async function digestOf(pg, uri, sql) {
  const client = new pg.Client({ connectionString: uri });
  await client.connect();
  try {
    const { rows } = await client.query(sql);
    return toDigest(rows);
  } finally {
    await client.end();
  }
}

export async function run(argv) {
  const allowRowDrift = argv.includes("--allow-row-drift");
  const names = argv.filter((a) => !a.startsWith("--"));
  const sourceTemplate = process.env.RESTORE_SOURCE_URI;
  const targetTemplate = process.env.RESTORE_TARGET_URI;
  if (!sourceTemplate || !targetTemplate) {
    console.error(
      "error: set RESTORE_SOURCE_URI and RESTORE_TARGET_URI (templates containing {db})",
    );
    return 2;
  }
  const dbs = names.length > 0 ? names : declaredDatabases();
  const sql = readFileSync(join(here, "restore-digest.sql"), "utf8");
  const pg = createRequire(join(root, "services", "package.json"))("pg");

  let failed = 0;
  let drifted = 0;
  for (const db of dbs) {
    let source;
    let target;
    try {
      [source, target] = await Promise.all([
        digestOf(pg, uriFor(sourceTemplate, db), sql),
        digestOf(pg, uriFor(targetTemplate, db), sql),
      ]);
    } catch (e) {
      // Never echo the error text: a driver error can carry the connection string.
      console.error(`error: could not read '${db}' (${e instanceof Error ? e.name : "failure"})`);
      return 2;
    }
    const { blocked, structural, rowDiffs } = diffDigests(source, target);
    if (blocked.length > 0) {
      console.error(`error: ${db}: ${blocked.join("; ")}`);
      return 2;
    }
    const rowTotal = Object.keys(source.rows).length;
    if (structural.length === 0 && (rowDiffs.length === 0 || allowRowDrift)) {
      const note = rowDiffs.length > 0 ? ` (${rowDiffs.length} table(s) differ in row count)` : "";
      console.log(`ok   ${db} (${rowTotal} tables)${note}`);
      if (rowDiffs.length > 0) {
        drifted += rowDiffs.length;
        for (const d of rowDiffs)
          console.log(`     note ${d.table}: source ${d.source}, target ${d.target}`);
      }
      continue;
    }
    failed++;
    console.log(`FAIL ${db}`);
    for (const s of structural) console.log(`     ${s}`);
    if (!allowRowDrift)
      for (const d of rowDiffs)
        console.log(`     rows ${d.table}: source ${d.source}, target ${d.target}`);
  }
  console.log(
    `compared ${dbs.length} database(s); ${failed} differ${drifted ? `; ${drifted} row-count note(s) allowed` : ""}`,
  );
  return failed === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run(process.argv.slice(2)).then(
    (code) => process.exit(code),
    () => {
      console.error("error: restore check failed");
      process.exit(2);
    },
  );
}
