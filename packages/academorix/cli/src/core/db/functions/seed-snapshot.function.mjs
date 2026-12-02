// Academorix file contract:
// Purpose: the local seed snapshot: dumps every local Encore service database after a full seed, restores them in parallel on a later run, and proves the restored world holds the same row count in every table.
// Boundary: talks to the local Encore cluster only (`encore db conn-uri <db> --env=local --superuser`, then pg_dump / pg_restore / psql with PG* variables, never the URI as an argument); the process runner is injected so tests run without a database. A connection value is never printed or written to the snapshot. Snapshots live in the user's cache folder, never in the repository.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { mapLimit } from "./map-limit.function.mjs";

/** Databases dumped or restored at once. */
export const DEFAULT_PARALLEL = 6;

/**
 * Row count of every table of a database, one `schema.table|count` line each (exact counts, not
 * estimates; the superuser the snapshot connects as is not bound by row-level security, so a
 * tenant-owned table counts every tenant).
 */
export const ROW_COUNT_SQL = `SELECT table_schema || '.' || table_name || '|' || (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text FROM information_schema.tables WHERE table_type = 'BASE TABLE' AND table_schema NOT IN ('pg_catalog', 'information_schema') ORDER BY 1`;

/**
 * @typedef {{ code: number, stdout: string, stderr: string }} ExecResult
 * @typedef {(command: string, args: string[], options?: { env?: Record<string, string>, cwd?: string }) => Promise<ExecResult>} Exec
 */

/** @type {Exec} */
export function defaultExec(command, args, { env, cwd } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (error) => resolve({ code: 127, stdout, stderr: String(error.message) }));
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

/**
 * Where snapshots live: ACADEMORIX_SEED_CACHE, else `<XDG_CACHE_HOME or ~/.cache>/academorix`.
 * @param {Record<string, string | undefined>} [env]
 */
export function cacheRoot(env = process.env, home = homedir()) {
  if (env.ACADEMORIX_SEED_CACHE) return env.ACADEMORIX_SEED_CACHE;
  return join(env.XDG_CACHE_HOME || join(home, ".cache"), "academorix");
}

/** The folder of one snapshot. */
export const snapshotDir = (root, key) => join(root, "seed-snapshots", key);

/** The PG* variables of a connection URI (so no password is ever a process argument). */
export function pgEnv(uri) {
  const url = new URL(uri.trim());
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!url.hostname || !database)
    throw new Error("the database connection answer was not a connection URI");
  return {
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: database,
    PGSSLMODE: url.searchParams.get("sslmode") ?? "disable",
  };
}

/** `schema.table|count` lines to an object, sorted by name. */
export function parseCounts(text) {
  const counts = {};
  for (const line of text.split("\n")) {
    const at = line.lastIndexOf("|");
    if (at <= 0) continue;
    counts[line.slice(0, at)] = Number(line.slice(at + 1));
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

/** Names of the tables whose row count differs between two worlds (a table in only one is listed too). */
export function diffCounts(expected, actual) {
  const names = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  return [...names].filter((n) => expected[n] !== actual[n]).sort();
}

const short = (text) => text.trim().split("\n").slice(-3).join(" | ").slice(0, 300);

/** Connection variables of one local database. */
async function connect(exec, servicesDir, name) {
  const r = await exec("encore", ["db", "conn-uri", name, "--env=local", "--superuser"], {
    cwd: servicesDir,
  });
  if (r.code !== 0) throw new Error(`encore db conn-uri ${name} failed: ${short(r.stderr)}`);
  return pgEnv(r.stdout);
}

async function countRows(exec, env) {
  const r = await exec("psql", ["-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", ROW_COUNT_SQL], {
    env,
  });
  if (r.code !== 0) throw new Error(`row count failed: ${short(r.stderr)}`);
  return parseCounts(r.stdout);
}

/**
 * Reads a snapshot's manifest; null when it is missing, unreadable, of another key, or one of its
 * dump files is gone or a different size.
 * @param {string} dir
 * @param {string} key
 */
export function readManifest(dir, key) {
  try {
    const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
    if (manifest.key !== key || !Array.isArray(manifest.databases)) return null;
    for (const d of manifest.databases) {
      if (statSync(join(dir, d.file)).size !== d.bytes) return null;
    }
    return manifest;
  } catch {
    return null;
  }
}

/**
 * Dumps every database into a new snapshot folder and moves it into place when all are done.
 * @param {{ exec: Exec, servicesDir: string, names: string[], root: string, key: string, seedSeconds: number, parallel?: number, log?: (line: string) => void, now?: () => Date }} o
 */
export async function dumpWorld(o) {
  const {
    exec,
    servicesDir,
    names,
    root,
    key,
    seedSeconds,
    parallel = DEFAULT_PARALLEL,
    log = () => {},
    now = () => new Date(),
  } = o;
  const finalDir = snapshotDir(root, key);
  const tmpDir = `${finalDir}.partial-${process.pid}`;
  mkdirSync(tmpDir, { recursive: true });
  try {
    const databases = await mapLimit(names, parallel, async (name) => {
      const env = await connect(exec, servicesDir, name);
      const file = `${name}.dump`;
      const r = await exec("pg_dump", ["-Fc", "--no-owner", "--no-acl", "-f", join(tmpDir, file)], {
        env,
      });
      if (r.code !== 0) throw new Error(`pg_dump ${name} failed: ${short(r.stderr)}`);
      const counts = await countRows(exec, env);
      log(`  dumped ${name}`);
      return { name, file, bytes: statSync(join(tmpDir, file)).size, counts };
    });
    const manifest = { format: 1, key, createdAt: now().toISOString(), seedSeconds, databases };
    writeFileSync(join(tmpDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    if (existsSync(finalDir)) rmSync(finalDir, { recursive: true, force: true });
    renameSync(tmpDir, finalDir);
    return manifest;
  } catch (error) {
    rmSync(tmpDir, { recursive: true, force: true });
    throw error;
  }
}

/**
 * Restores every database of a snapshot (each in one transaction, replacing what it holds) and
 * compares the row count of every table with the count taken when the snapshot was made.
 * @returns {Promise<{ restored: number, mismatches: { database: string, tables: string[] }[] }>}
 */
export async function restoreWorld(o) {
  const { exec, servicesDir, manifest, dir, parallel = DEFAULT_PARALLEL, log = () => {} } = o;
  const results = await mapLimit(manifest.databases, parallel, async (d) => {
    const env = await connect(exec, servicesDir, d.name);
    const r = await exec(
      "pg_restore",
      [
        "--clean",
        "--if-exists",
        "--no-owner",
        "--no-acl",
        "--single-transaction",
        "--exit-on-error",
        "-d",
        env.PGDATABASE,
        join(dir, d.file),
      ],
      { env },
    );
    if (r.code !== 0) throw new Error(`pg_restore ${d.name} failed: ${short(r.stderr)}`);
    const tables = diffCounts(d.counts, await countRows(exec, env));
    log(`  restored ${d.name}`);
    return { database: d.name, tables };
  });
  return { restored: results.length, mismatches: results.filter((r) => r.tables.length > 0) };
}

/** Keeps the `keep` newest snapshot folders (by name pattern only: sixteen hex characters) and removes the rest. */
export function pruneSnapshots(root, keep = 2) {
  const base = join(root, "seed-snapshots");
  if (!existsSync(base)) return [];
  const folders = readdirSync(base)
    .filter((n) => /^[0-9a-f]{16}$/.test(n))
    .map((n) => ({ n, at: statSync(join(base, n)).mtimeMs }))
    .sort((a, b) => b.at - a.at);
  const removed = folders.slice(keep).map((f) => f.n);
  for (const n of removed) rmSync(join(base, n), { recursive: true, force: true });
  return removed;
}
