// Migration order (ACA-2851): the shared, pure part of the merge-time gate (check-migration-order.mjs), the deploy-time
// guard (migration-deploy-guard.mjs) and the all-migrations sweep (migration-sweep.mjs).
//
// Why: Encore records ONE number per database (schema_migrations.version, the last migration applied) and runs only the
// files numbered above it. A migration numbered at or below a database's applied version never runs, and nobody is told:
// the schema drifts from the code. Unique numbers (check-migration-numbers.mjs) are not enough. Found while re-cutting
// ACA-736 (care/safety 19 deployed ahead of 15/16 and 17/18 that were still on their way).
//
// Everything here is pure or reads git; nothing writes. A git reader is `git(args, { allowFail })` returning
// `{ status, stdout }`; `makeGit` builds the real one (plain `git`, optionally `--git-dir`).
import { spawnSync } from "node:child_process";
import { posix } from "node:path";

/** A file Encore reads as a migration: `<number>_<name>.up.sql` (or `.down.sql`). */
export const MIGRATION_FILE = /^(\d+)_[A-Za-z0-9_.-]+\.(up|down)\.sql$/;
/** A path straight inside a folder called `migrations` somewhere under services/. */
const IN_MIGRATIONS = /^services\/(?:[^/]+\/)*migrations\/[^/]+$/;

/**
 * One migration file from a repository path, or null when the path is not one.
 * @param {string} path repository path, e.g. services/care/safety/migrations/19_x.up.sql
 * @param {string} [blob] git blob id, when known
 */
export function parseMigrationPath(path, blob) {
  if (!IN_MIGRATIONS.test(path) || path.split("/").includes("node_modules")) return null;
  const file = posix.basename(path);
  const m = MIGRATION_FILE.exec(file);
  if (!m) return null;
  return {
    path,
    dir: posix.dirname(path),
    file,
    number: Number(m[1]),
    direction: m[2],
    blob: blob ?? null,
  };
}

/** `services/care/safety/migrations` → `care/safety`. */
export function serviceOf(dir) {
  return dir.replace(/^services\//, "").replace(/\/migrations$/, "");
}

/**
 * Migration folders → their files, sorted by number then name.
 * @param {Array<string | { path: string, blob?: string }>} files
 * @returns {Map<string, Array<ReturnType<typeof parseMigrationPath>>>}
 */
export function inventory(files) {
  const inv = new Map();
  for (const f of files) {
    const e = typeof f === "string" ? parseMigrationPath(f) : parseMigrationPath(f.path, f.blob);
    if (!e) continue;
    const list = inv.get(e.dir) ?? [];
    list.push(e);
    inv.set(e.dir, list);
  }
  for (const list of inv.values())
    list.sort((a, b) => a.number - b.number || a.file.localeCompare(b.file));
  return new Map([...inv].sort(([a], [b]) => a.localeCompare(b)));
}

/** The up files of one folder (the ones Encore runs on deploy). */
export function upFiles(list) {
  return (list ?? []).filter((e) => e.direction === "up");
}

/** The highest up number of one folder, or null when it has none. */
export function highest(list) {
  const numbers = upFiles(list).map((e) => e.number);
  return numbers.length ? Math.max(...numbers) : null;
}

/** Two files with one number in one folder (up and down counted apart). */
export function findDuplicates(inv) {
  const out = [];
  for (const [dir, list] of inv) {
    const byKey = new Map();
    for (const e of list) {
      const key = `${e.direction}:${e.number}`;
      byKey.set(key, [...(byKey.get(key) ?? []), e.file]);
    }
    for (const [key, files] of byKey) {
      if (files.length < 2) continue;
      const [direction, number] = key.split(":");
      out.push({
        kind: "duplicate",
        dir,
        service: serviceOf(dir),
        number: Number(number),
        direction,
        files,
      });
    }
  }
  return out;
}

/**
 * Merge-time rule: a branch may only ADD migrations numbered above its base's highest for that folder.
 * "Added" = an up file in `head` whose path is in neither the merge-base nor the base tip; the base's highest is taken
 * over both (the base may have moved on since the branch was cut). A folder the base does not have is new: any number.
 * @param {{ head: Map, mergeBase: Map, baseTip: Map }} p inventories
 */
export function mergeOrderProblems({ head, mergeBase, baseTip }) {
  const problems = [];
  for (const [dir, list] of head) {
    const base = [...(mergeBase.get(dir) ?? []), ...(baseTip.get(dir) ?? [])];
    const top = highest(base);
    if (top === null) continue;
    const known = new Set(base.map((e) => e.file));
    for (const e of upFiles(list)) {
      if (known.has(e.file) || e.number > top) continue;
      problems.push({
        kind: "below-base",
        dir,
        service: serviceOf(dir),
        file: e.file,
        number: e.number,
        highest: top,
        nextFree: Math.max(top, highest(list) ?? 0) + 1,
      });
    }
  }
  return problems;
}

/**
 * Sweep: every migration that would land at or below what an environment already has.
 * `files` are the candidates (folder → files, each with a `from` label); `deployed` the deployed tree's inventory;
 * `applied` folder → applied version (when read). A candidate that the deployed tree holds by path is not new.
 */
export function belowDeployed({ candidates, deployed, applied = new Map() }) {
  const out = [];
  for (const [dir, list] of candidates) {
    const dep = deployed.get(dir) ?? [];
    const depTop = highest(dep);
    const app = applied.get(dir);
    const limit = Math.max(depTop ?? -1, typeof app === "number" ? app : -1);
    if (limit < 0) continue;
    const known = new Set(dep.map((e) => e.file));
    for (const e of upFiles(list)) {
      if (known.has(e.file) || e.number > limit) continue;
      out.push({
        kind: "below-deployed",
        dir,
        service: serviceOf(dir),
        file: e.file,
        number: e.number,
        from: e.from ?? null,
        deployedHighest: depTop,
        applied: typeof app === "number" ? app : null,
      });
    }
  }
  return out;
}

const DECLARATION = /new\s+SQLDatabase\(/;
const DECLARATION_WITH_MIGRATIONS =
  /new\s+SQLDatabase\(\s*(["'`])([A-Za-z0-9_-]+)\1\s*,\s*\{[^}]*?\bmigrations\s*:\s*(["'`])([^"'`]+)\3/;

/**
 * One `new SQLDatabase("name", { migrations: "./migrations" })` line → the database and its folder.
 * A line that declares a database in a shape this does not read gives `{ unparsed }` (the guard then refuses any folder
 * it cannot map, rather than guess).
 */
export function parseDeclaration(path, text) {
  if (!DECLARATION.test(text)) return null;
  const m = DECLARATION_WITH_MIGRATIONS.exec(text);
  if (!m) return { path, unparsed: text.trim().slice(0, 160) };
  return { path, name: m[2], dir: posix.normalize(posix.join(posix.dirname(path), m[4])) };
}

/**
 * Folders → database names. Problems: a folder with no database, a folder two databases claim, a database name used twice.
 * @param {Map} inv migration folders
 * @param {Array<ReturnType<typeof parseDeclaration>>} declarations
 */
export function mapDatabases(inv, declarations) {
  const byDir = new Map();
  const byName = new Map();
  const problems = [];
  const unparsed = declarations.filter((d) => d && d.unparsed);
  for (const d of declarations) {
    if (!d || d.unparsed) continue;
    byDir.set(d.dir, [...(byDir.get(d.dir) ?? []), d]);
    byName.set(d.name, [...(byName.get(d.name) ?? []), d]);
  }
  const databases = [];
  for (const [dir, entries] of inv) {
    const owners = byDir.get(dir) ?? [];
    if (owners.length === 0) {
      problems.push(
        `${serviceOf(dir)}: no \`new SQLDatabase(..., { migrations })\` declares ${dir}` +
          (unparsed.length
            ? ` (unread declarations: ${unparsed.map((u) => `${u.path}: ${u.unparsed}`).join("; ")})`
            : ""),
      );
      continue;
    }
    if (owners.length > 1) {
      problems.push(
        `${serviceOf(dir)}: ${dir} is claimed by ${owners.map((o) => `${o.name} (${o.path})`).join(", ")}`,
      );
      continue;
    }
    databases.push({ name: owners[0].name, dir, entries });
  }
  for (const [name, decls] of byName)
    if (decls.length > 1)
      problems.push(
        `database name ${name} is declared ${decls.length} times: ${decls.map((d) => d.path).join(", ")}`,
      );
  return { databases, problems };
}

/**
 * Deploy-time verdict. For every database of the release:
 *   - its applied version could not be read → REFUSE (fails closed), unless the deployed revision does not declare that
 *     database at all (a new database: Encore creates it and runs every file);
 *   - schema_migrations marked dirty → REFUSE;
 *   - an up file numbered at or below the applied version that the deployed revision does not hold (by file name) →
 *     REFUSE, naming service, file and applied version: Encore would skip it.
 * An up file at or below the applied version that the deployed revision holds with other content is a warning (an
 * applied migration edited afterwards never re-runs).
 * @param {object} p
 * @param {Array<{ name: string, dir: string, entries: Array }>} p.release
 * @param {Map | null} p.deployed the deployed revision's inventory (null: unknown → every database refused)
 * @param {Set<string>} p.deployedNames database names the deployed revision declares
 * @param {Map<string, { state: "read", version: number | null, dirty: boolean } | { state: "unreadable", reason: string }>} p.applied
 */
export function deployVerdict({ release, deployed, deployedNames, applied }) {
  const refusals = [];
  const warnings = [];
  const notes = [];
  for (const db of release) {
    const service = serviceOf(db.dir);
    const top = highest(db.entries);
    if (!deployed) {
      refusals.push({ db: db.name, service, reason: "the deployed revision is unknown" });
      continue;
    }
    const a = applied.get(db.name);
    if (!a || a.state !== "read") {
      const why = a && a.state === "unreadable" ? a.reason : "not read";
      if (!deployedNames.has(db.name)) {
        notes.push(
          `${service}: database ${db.name} is new in this release (the deployed revision does not declare it; applied version ${why}); Encore creates it and runs every file`,
        );
        continue;
      }
      refusals.push({ db: db.name, service, reason: `cannot read the applied version: ${why}` });
      continue;
    }
    if (a.dirty) {
      refusals.push({
        db: db.name,
        service,
        applied: a.version,
        reason: `schema_migrations is marked dirty at version ${a.version}`,
      });
      continue;
    }
    if (a.version === null) {
      notes.push(`${service}: database ${db.name} has no migration applied yet`);
      continue;
    }
    const dep = deployed.get(db.dir) ?? [];
    for (const e of upFiles(db.entries)) {
      if (e.number > a.version) continue;
      const same = upFiles(dep).find((d) => d.file === e.file);
      if (!same) {
        refusals.push({
          db: db.name,
          service,
          file: e.file,
          number: e.number,
          applied: a.version,
          nextFree: Math.max(a.version, top ?? 0) + 1,
          reason: `${e.file} (number ${e.number}) is at or below the applied version ${a.version} and is not in the deployed revision: Encore would skip it`,
        });
      } else if (same.blob && e.blob && same.blob !== e.blob) {
        warnings.push(
          `${service}: ${e.file} was applied (version ${a.version}) and has changed since; the change never runs`,
        );
      }
    }
    if (top !== null && a.version > top)
      warnings.push(
        `${service}: applied version ${a.version} is above the release's highest migration ${top} (a rollback?)`,
      );
  }
  return { ok: refusals.length === 0, refusals, warnings, notes };
}

/** The real git reader: plain `git`, optionally against `gitDir`. Read-only subcommands only are ever passed. */
export function makeGit({ gitDir, cwd } = {}) {
  return (args, { allowFail = false } = {}) => {
    const full = gitDir ? ["--git-dir", gitDir, ...args] : args;
    const r = spawnSync("git", full, { cwd, encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
    const status = r.error ? 127 : (r.status ?? 128);
    if (status !== 0 && !allowFail)
      throw new Error(
        `git ${args[0]} failed: ${(r.error?.message ?? r.stderr ?? "").trim().slice(0, 300)}`,
      );
    return { status, stdout: r.stdout ?? "" };
  };
}

/** The full commit id of `rev`, or null. */
export function resolveCommit(git, rev) {
  const r = git(["rev-parse", "--verify", "--quiet", `${rev}^{commit}`], { allowFail: true });
  const sha = r.stdout.trim();
  return r.status === 0 && /^[0-9a-f]{40}$/.test(sha) ? sha : null;
}

/** Every file under services/ at `rev`, with its blob id. */
export function treeFiles(git, rev) {
  const out = git(["ls-tree", "-r", "-z", rev, "--", "services"]).stdout;
  const files = [];
  for (const rec of out.split("\0")) {
    if (!rec) continue;
    const tab = rec.indexOf("\t");
    const [, type, blob] = rec.slice(0, tab).split(" ");
    if (type === "blob") files.push({ path: rec.slice(tab + 1), blob });
  }
  return files;
}

/** The migration inventory of `rev`. */
export function revInventory(git, rev) {
  return inventory(treeFiles(git, rev));
}

/** Every `new SQLDatabase(` declaration in the non-test TypeScript under services/ at `rev`. */
export function revDeclarations(git, rev) {
  const r = git(
    [
      "grep",
      "-I",
      "-n",
      "-E",
      "new[[:space:]]+SQLDatabase\\(",
      rev,
      "--",
      "services/*.ts",
      ":(exclude)*.test.ts",
      ":(exclude)*node_modules*",
    ],
    { allowFail: true },
  );
  if (r.status !== 0 && r.status !== 1) throw new Error(`git grep failed at ${rev}`);
  const prefix = `${rev}:`;
  const out = [];
  for (const line of r.stdout.split("\n")) {
    if (!line.startsWith(prefix)) continue;
    const rest = line.slice(prefix.length);
    const m = /^([^:]+):(\d+):(.*)$/.exec(rest);
    if (!m) continue;
    const d = parseDeclaration(m[1], m[3]);
    if (d) out.push(d);
  }
  return out;
}

/** The databases (name, folder, files) of `rev`, with mapping problems. */
export function revDatabases(git, rev) {
  return mapDatabases(revInventory(git, rev), revDeclarations(git, rev));
}
