#!/usr/bin/env node
// Backup restore drill check (backlog 1.1, docs/runbooks/backups-and-restore.md).
//
//   RESTORE_CHECK_URL=<staging branch URL> node tools/scripts/restore-check.mjs snapshot > snap.json
//   RESTORE_CHECK_URL=<restored branch URL> node tools/scripts/restore-check.mjs verify snap.json
//
// Per Encore database (names parsed from services/**/db.ts, or RESTORE_CHECK_DBS=a,b,c): runs ANALYZE, then
// records every table's row estimate (pg_class.reltuples) and the latest applied migration. reltuples is read
// from the catalog, so the check sees counts through FORCE RLS without reading a single row: no PII leaves
// the database and the snapshot file holds only table names and numbers.
// The URL is never printed; it is split into libpq PG* env vars so the password stays out of argv.
// Needs `psql` on PATH. Exit 1 when verify finds a missing database/table, a migration mismatch or a count
// mismatch (exact under SAMPLE_EXACT rows, within 1% above, where ANALYZE samples).
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// ANALYZE reads every row of a table up to 300 x default_statistics_target (100) rows.
export const SAMPLE_EXACT = 30_000;

const SQL = `ANALYZE;
SELECT json_build_object(
  'tables', (SELECT coalesce(json_object_agg(n.nspname || '.' || c.relname, greatest(c.reltuples, 0)::bigint), '{}')
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE c.relkind IN ('r', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema')
               AND n.nspname NOT LIKE 'pg_toast%'),
  'migration', (SELECT max(version) FROM schema_migrations))`;

/** Encore database names declared in services/**\/db.ts. */
export function encoreDatabases(root) {
  const names = new Set();
  const walk = (dir) => {
    for (const e of readdirSync(dir)) {
      if (e === "node_modules" || e.startsWith(".")) continue;
      const p = join(dir, e);
      if (statSync(p).isDirectory()) walk(p);
      else if (e === "db.ts")
        for (const m of readFileSync(p, "utf8").matchAll(/new SQLDatabase\("([\w-]+)"/g))
          names.add(m[1]);
    }
  };
  walk(join(root, "services"));
  return [...names].sort();
}

/** libpq env vars for one database on the branch the URL points at. */
export function pgEnv(url, db) {
  const u = new URL(url);
  return {
    PGHOST: u.hostname,
    PGPORT: u.port || "5432",
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: db,
    PGSSLMODE: u.searchParams.get("sslmode") ?? "require",
  };
}

/** Problems found comparing a restored snapshot against the source snapshot; empty means the restore matches. */
export function compare(source, restored) {
  const problems = [];
  for (const [db, want] of Object.entries(source)) {
    const got = restored[db];
    if (!got) {
      problems.push(`${db}: database missing`);
      continue;
    }
    if (String(got.migration) !== String(want.migration))
      problems.push(`${db}: migration ${got.migration} != ${want.migration}`);
    for (const [table, n] of Object.entries(want.tables)) {
      const m = got.tables[table];
      if (m === undefined) problems.push(`${db}.${table}: table missing`);
      else if (n < SAMPLE_EXACT ? m !== n : Math.abs(m - n) > n * 0.01)
        problems.push(`${db}.${table}: ${m} rows != ${n}`);
    }
  }
  return problems;
}

function snapshot(url, dbs) {
  const out = {};
  for (const db of dbs) {
    try {
      const raw = execFileSync("psql", ["-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", SQL], {
        env: { ...process.env, ...pgEnv(url, db) },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      out[db] = JSON.parse(raw.trim().split("\n").at(-1));
    } catch (e) {
      // stderr from psql can echo the host, never the password; keep only its first line.
      console.error(`${db}: ${String(e.stderr ?? e.message).split("\n")[0]}`);
      out[db] = null;
    }
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, file] = process.argv.slice(2);
  const url = process.env.RESTORE_CHECK_URL;
  if (!url || !["snapshot", "verify"].includes(mode) || (mode === "verify" && !file)) {
    console.error(
      "usage: RESTORE_CHECK_URL=… restore-check.mjs snapshot > snap.json | verify snap.json",
    );
    process.exit(2);
  }
  const root = fileURLToPath(new URL("../..", import.meta.url));
  const dbs = process.env.RESTORE_CHECK_DBS?.split(",").filter(Boolean) ?? encoreDatabases(root);
  if (mode === "snapshot") {
    const snap = snapshot(url, dbs);
    process.stdout.write(
      JSON.stringify({ takenAt: new Date().toISOString(), databases: snap }, null, 2) + "\n",
    );
    process.exit(Object.values(snap).includes(null) ? 1 : 0);
  }
  const source = JSON.parse(readFileSync(file, "utf8"));
  const wanted = Object.fromEntries(Object.entries(source.databases).filter(([, v]) => v));
  const problems = compare(wanted, snapshot(url, Object.keys(wanted)));
  const tables = Object.values(wanted).reduce((s, d) => s + Object.keys(d.tables).length, 0);
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  console.log(
    `restore matches snapshot ${source.takenAt}: ${Object.keys(wanted).length} databases, ${tables} tables`,
  );
}
