#!/usr/bin/env node
// Deploy-time migration-order guard (ACA-2851): the real safety net, run as a BLOCKING step before every backend roll
// (backend.yml deploy job, tools/box/academorix-deploy, tools/scripts/deploy-backend.sh).
//
// Encore records one number per database (schema_migrations.version) and runs only the migrations above it. Before the
// roll this reads that number for every database of the release, READ-ONLY, and refuses the roll when the release
// holds a migration at or below it that the deployed revision does not have (Encore would skip it: silent drift). It
// names the service, the file and the applied version.
//
//   node ci/scripts/migration-deploy-guard.mjs --env <encore env> --release <full sha>
//        [--app academorix-xt52] [--git-dir <dir>] [--app-root <dir holding encore.app>]
//   node ci/scripts/migration-deploy-guard.mjs --dry-run --env <env> --release <sha> [--deployed-sha <sha>] [--applied <file.json>]
//
// How it reads, and why that never writes:
//   - the deployed revision: GET https://<env>-<app>.encr.app/health ("revision", the commit the environment serves);
//   - each applied version: `encore db conn-uri <db> --env <env>` with the default READ role (never --write, --admin or
//     --superuser), then `psql` with PGOPTIONS default_transaction_read_only=on and two SELECT statements
//     (SQL_HAS_TABLE, SQL_VERSION). The connection string is a temporary credential: it goes to psql through PG*
//     variables, never on a command line, never printed (errors are scrubbed);
//   - the Encore CLI authenticates with ENCORE_AUTH_KEY from the deploy environment's secrets (GitHub Environment secret,
//     Infisical <env>:/box/deploy through encore-login --auth-key). Never a file; never logged.
//   - git: ls-tree, grep, rev-parse only.
//
// FAILS CLOSED: no ENCORE_AUTH_KEY, no `encore` or `psql`, an unreadable /health, a deployed revision git does not have,
// a database whose version it cannot read, a dirty schema_migrations, a migration folder it cannot map to a database:
// each REFUSES the roll (exit 1). It never skips. The one exception is a database the deployed revision does not declare
// at all: it is new, has no applied version, and Encore runs every file.
//
// --dry-run (local use): the same reads and the same exit codes; it may also take the deployed revision
// (--deployed-sha) and the applied versions (--applied, JSON {"<database>": <version> | null}) by hand. Both are
// refused without --dry-run, so a deploy can never be fed them.
//
// Exit: 0 the roll may go, 1 REFUSE the roll, 2 a wrong command line.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  deployVerdict,
  makeGit,
  resolveCommit,
  revDatabases,
  revDeclarations,
  revInventory,
  serviceOf,
} from "./migration-order-lib.mjs";

export const DEFAULT_APP = "academorix-xt52";
/** The only SQL the guard sends. Both are SELECTs, inside a read-only session, over a read-role connection. */
export const SQL_HAS_TABLE = "SELECT to_regclass('public.schema_migrations') IS NOT NULL";
export const SQL_VERSION =
  "SELECT coalesce(max(version)::text, '') || '|' || coalesce(bool_or(dirty)::text, 'false') FROM public.schema_migrations";
export const READ_ONLY_PGOPTIONS = "-c default_transaction_read_only=on";
const ENV_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
const SHA = /^[0-9a-f]{40}$/;

/** Text safe to print: no connection string, no password, one line, short. */
export function scrub(text, secrets = []) {
  let t = String(text ?? "");
  for (const s of secrets) if (s && s.length >= 4) t = t.split(s).join("<redacted>");
  return t
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "postgres://<redacted>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

/** A postgres:// URI → the PG* variables psql reads (so the credential is never an argument). */
export function pgEnvFromUri(uri) {
  const u = new URL(uri);
  if (u.protocol !== "postgres:" && u.protocol !== "postgresql:")
    throw new Error("encore db conn-uri did not print a postgres:// connection string");
  const vars = {
    PGHOST: decodeURIComponent(u.hostname),
    PGPORT: u.port || "5432",
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.replace(/^\//, "")),
    PGOPTIONS: READ_ONLY_PGOPTIONS,
    PGCONNECT_TIMEOUT: "20",
  };
  const ssl = u.searchParams.get("sslmode");
  if (ssl) vars.PGSSLMODE = ssl;
  if (!vars.PGHOST || !vars.PGDATABASE)
    throw new Error("the connection string has no host or database");
  return vars;
}

/**
 * Read one database's applied version, read-only. Returns `{ state: "read", version, dirty }` or
 * `{ state: "unreadable", reason }`; never throws.
 * @param {string} db database name
 * @param {{ env: string, appRoot: string, run: Function, baseEnv: Record<string, string | undefined> }} o
 */
export function readApplied(db, { env, appRoot, run, baseEnv }) {
  const uriRun = run("encore", ["db", "conn-uri", db, "--env", env], {
    cwd: appRoot,
    env: baseEnv,
  });
  if (uriRun.status !== 0)
    return {
      state: "unreadable",
      reason: `encore db conn-uri exited ${uriRun.status}: ${scrub(uriRun.stderr || uriRun.stdout)}`,
    };
  const uri = uriRun.stdout.trim().split("\n").pop() ?? "";
  let pg;
  try {
    pg = pgEnvFromUri(uri.trim());
  } catch (e) {
    return {
      state: "unreadable",
      reason: scrub(e instanceof Error ? e.message : String(e), [uri]),
    };
  }
  const psqlEnv = {
    PATH: baseEnv.PATH ?? "/usr/local/bin:/usr/bin:/bin",
    HOME: baseEnv.HOME ?? "/tmp",
    ...pg,
  };
  const psql = (sql) =>
    run("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql], {
      cwd: appRoot,
      env: psqlEnv,
    });
  const secrets = [uri, pg.PGPASSWORD];
  const has = psql(SQL_HAS_TABLE);
  if (has.status !== 0)
    return {
      state: "unreadable",
      reason: `psql exited ${has.status}: ${scrub(has.stderr, secrets)}`,
    };
  const hasTable = has.stdout.trim();
  if (hasTable === "f") return { state: "read", version: null, dirty: false };
  if (hasTable !== "t")
    return {
      state: "unreadable",
      reason: `unexpected answer to the table check: ${scrub(hasTable, secrets)}`,
    };
  const v = psql(SQL_VERSION);
  if (v.status !== 0)
    return { state: "unreadable", reason: `psql exited ${v.status}: ${scrub(v.stderr, secrets)}` };
  const m = /^(\d*)\|(true|false)$/.exec(v.stdout.trim());
  if (!m)
    return {
      state: "unreadable",
      reason: `unexpected version answer: ${scrub(v.stdout, secrets)}`,
    };
  return { state: "read", version: m[1] === "" ? null : Number(m[1]), dirty: m[2] === "true" };
}

/** GET the environment's /health and return its "revision" (a full sha), or throw. */
export async function fetchRevision(url, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(url, {
    method: "GET",
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`${url} answered HTTP ${res.status}`);
  const body = await res.json();
  const rev = body && typeof body === "object" ? body.revision : undefined;
  if (typeof rev !== "string" || !SHA.test(rev))
    throw new Error(`${url} has no full commit sha in "revision"`);
  return rev;
}

/** The real command runner: no shell, bounded, output captured. */
export function runCommand(cmd, args, { cwd, env }) {
  const r = spawnSync(cmd, args, {
    cwd,
    env,
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return {
    status: r.error ? 127 : (r.status ?? 128),
    stdout: r.stdout ?? "",
    stderr: r.error ? r.error.message : (r.stderr ?? ""),
  };
}

/** Parse --applied JSON ({"db": version | null}) into readApplied-shaped results. */
export function appliedFromJson(text) {
  const doc = JSON.parse(text);
  if (!doc || typeof doc !== "object" || Array.isArray(doc))
    throw new Error("--applied must be a JSON object");
  const out = new Map();
  for (const [db, v] of Object.entries(doc)) {
    if (v === null) out.set(db, { state: "read", version: null, dirty: false });
    else if (Number.isInteger(v) && v >= 0)
      out.set(db, { state: "read", version: v, dirty: false });
    else throw new Error(`--applied: ${db} must be a whole number or null`);
  }
  return out;
}

/**
 * The guard. Returns `{ code, lines }`.
 * @param {string[]} argv
 * @param {object} [deps] injectable for tests
 */
export async function main(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const run = deps.run ?? runCommand;
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const readFile = deps.readFile ?? ((p) => readFileSync(p, "utf8"));
  const lines = [];
  const say = (l) => lines.push(`migration-deploy-guard: ${l}`);
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        env: { type: "string" },
        release: { type: "string" },
        app: { type: "string", default: DEFAULT_APP },
        "git-dir": { type: "string" },
        "app-root": { type: "string" },
        "dry-run": { type: "boolean", default: false },
        "deployed-sha": { type: "string" },
        applied: { type: "string" },
      },
    }));
  } catch (e) {
    say(e instanceof Error ? e.message : String(e));
    return { code: 2, lines };
  }
  const dry = values["dry-run"] === true;
  const envName = values.env ?? "";
  const release = values.release ?? "";
  const app = values.app ?? DEFAULT_APP;
  if (!ENV_NAME.test(envName)) {
    say(`--env must be an Encore environment name (got '${envName}')`);
    return { code: 2, lines };
  }
  if (!SHA.test(release)) {
    say(`--release must be a full 40-hex commit sha (got '${release}')`);
    return { code: 2, lines };
  }
  if (!ENV_NAME.test(app)) {
    say(`--app must be an Encore app id (got '${app}')`);
    return { code: 2, lines };
  }
  if (!dry && (values["deployed-sha"] !== undefined || values.applied !== undefined)) {
    say(
      "--deployed-sha and --applied are for --dry-run only: a deploy reads both from the environment",
    );
    return { code: 2, lines };
  }
  const tag = dry ? "DRY-RUN " : "";
  const git = deps.git ?? makeGit({ gitDir: values["git-dir"] });
  const appRoot = resolve(
    values["app-root"] ?? fileURLToPath(new URL("../../services", import.meta.url)),
  );
  const refuse = (why) => {
    say(`${tag}REFUSE the roll of ${release.slice(0, 10)} to ${envName}: ${why}`);
    return { code: 1, lines };
  };

  // 1. The release: its databases and their migration files.
  if (resolveCommit(git, release) !== release)
    return refuse(`git does not have the release commit ${release}`);
  let rel;
  try {
    rel = revDatabases(git, release);
  } catch (e) {
    return refuse(
      `cannot read the release's migrations: ${scrub(e instanceof Error ? e.message : String(e))}`,
    );
  }
  if (rel.problems.length) {
    for (const p of rel.problems) say(`${tag}REFUSED ${p}`);
    return refuse("a migration folder the guard cannot map to one database (fix the declaration)");
  }

  // 2. The deployed revision: the environment's own /health (Encore's URL for the environment, never a custom host).
  let deployedSha;
  const healthUrl = `https://${envName}-${app}.encr.app/health`;
  if (dry && values["deployed-sha"] !== undefined) {
    deployedSha = values["deployed-sha"];
    if (!SHA.test(deployedSha)) {
      say(`--deployed-sha must be a full 40-hex commit sha (got '${deployedSha}')`);
      return { code: 2, lines };
    }
  } else {
    try {
      deployedSha = await fetchRevision(healthUrl, fetchImpl);
    } catch (e) {
      return refuse(
        `cannot read the deployed revision from ${healthUrl} (${scrub(e instanceof Error ? e.message : String(e))}); without it no migration can be classified`,
      );
    }
  }
  if (resolveCommit(git, deployedSha) !== deployedSha)
    return refuse(
      `git does not have the deployed revision ${deployedSha} (fetch it; the guard never guesses)`,
    );
  let deployedInv;
  let deployedNames;
  try {
    deployedInv = revInventory(git, deployedSha);
    deployedNames = new Set(
      revDeclarations(git, deployedSha)
        .filter((d) => d && !d.unparsed)
        .map((d) => d.name),
    );
  } catch (e) {
    return refuse(
      `cannot read the deployed revision's migrations: ${scrub(e instanceof Error ? e.message : String(e))}`,
    );
  }
  say(
    `${tag}env ${envName}, release ${release.slice(0, 10)}, deployed ${deployedSha.slice(0, 10)}${dry && values["deployed-sha"] !== undefined ? " (given by hand)" : ` (from ${healthUrl})`}, ${rel.databases.length} databases`,
  );

  // 3. The applied versions, read-only.
  let applied = new Map();
  if (dry && values.applied !== undefined) {
    try {
      applied = appliedFromJson(readFile(values.applied));
    } catch (e) {
      say(`--applied: ${e instanceof Error ? e.message : String(e)}`);
      return { code: 2, lines };
    }
  } else {
    if (!dry && !(env.ENCORE_AUTH_KEY ?? "").trim())
      return refuse(
        "no ENCORE_AUTH_KEY in the deploy environment (GitHub Environment secret / Infisical <env>:/box/deploy): the applied versions cannot be read",
      );
    if (!existsSync(join(appRoot, "encore.app")))
      return refuse(`no encore.app in ${appRoot} (the Encore CLI needs the linked app)`);
    let appId = "";
    try {
      appId = String(JSON.parse(readFile(join(appRoot, "encore.app"))).id ?? "");
    } catch {
      return refuse(`cannot read ${join(appRoot, "encore.app")}`);
    }
    if (appId !== app)
      return refuse(
        `${join(appRoot, "encore.app")} is linked to '${appId}', not '${app}' (the CLI would read another app)`,
      );
    for (const tool of [
      ["encore", ["version"]],
      ["psql", ["--version"]],
    ]) {
      const r = run(tool[0], tool[1], { cwd: appRoot, env });
      if (r.status !== 0) return refuse(`${tool[0]} is not available (${scrub(r.stderr)})`);
    }
    for (const db of rel.databases)
      applied.set(db.name, readApplied(db.name, { env: envName, appRoot, run, baseEnv: env }));
  }

  // 4. The verdict.
  const v = deployVerdict({
    release: rel.databases,
    deployed: deployedInv,
    deployedNames,
    applied,
  });
  for (const db of rel.databases) {
    const a = applied.get(db.name);
    const state = !a
      ? "not read"
      : a.state === "read"
        ? `applied ${a.version ?? "none"}${a.dirty ? " (dirty)" : ""}`
        : "unreadable";
    say(`${tag}${serviceOf(db.dir)} (${db.name}): ${state}`);
  }
  for (const n of v.notes) say(`${tag}note: ${n}`);
  for (const w of v.warnings) say(`${tag}warning: ${w}`);
  for (const r of v.refusals)
    say(
      `${tag}REFUSED ${r.service}${r.file ? `: ${r.reason}. Renumber it to ${r.nextFree} or above.` : ` (${r.db}): ${r.reason}`}`,
    );
  if (!v.ok) return refuse(`${v.refusals.length} problem(s) above`);
  say(
    `${tag}ALLOWED: no migration at or below an applied version (${rel.databases.length} databases)`,
  );
  return { code: 0, lines };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = await main(process.argv.slice(2));
  for (const l of r.lines) (r.code ? console.error : console.log)(l);
  process.exit(r.code);
}
