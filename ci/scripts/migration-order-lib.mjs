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

/** `[1, 2, 3, 5, 7, 8]` → `1-3, 5, 7-8` (sorted numbers, for log lines). */
export function ranges(numbers) {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const parts = [];
  let start = null;
  let prev = null;
  for (const n of sorted) {
    if (start !== null && prev !== null && n === prev + 1) {
      prev = n;
      continue;
    }
    if (start !== null) parts.push(start === prev ? `${start}` : `${start}-${prev}`);
    start = n;
    prev = n;
  }
  if (start !== null) parts.push(start === prev ? `${start}` : `${start}-${prev}`);
  return parts.join(", ");
}

/**
 * The migration-file history of `revs` (ACA-2851 r2 c2): every commit on the FIRST-PARENT line of any of them (the
 * states that sat at the tip of the branch a roll is cut from; a merge counts as the change it made to its first
 * parent) that added or deleted an up migration file (renames read as delete + add), grouped by folder. Side-branch
 * commits are left out on purpose: they were never rolled, and their renumbering on the way in would read as skips.
 * `shallow` is true when the repository is a shallow clone (or cannot say): the history is then incomplete and must
 * not be used to prove that a migration ran.
 * @returns {{ shallow: boolean, events: Map<string, Array<{ commit: string, kind: "A" | "D", file: string, number: number }>> }}
 */
export function revMigrationHistory(git, revs) {
  const s = git(["rev-parse", "--is-shallow-repository"], { allowFail: true });
  const shallow = s.status !== 0 || s.stdout.trim() !== "false";
  const out = git([
    "log",
    "--first-parent",
    "-m",
    "--no-renames",
    "--format=%x01%H",
    "--name-status",
    "--diff-filter=AD",
    ...revs,
    "--",
    "services/*migrations/*.up.sql",
  ]).stdout;
  const events = new Map();
  let commit = "";
  for (const line of out.split("\n")) {
    if (line.startsWith("\u0001")) {
      commit = line.slice(1).trim();
      continue;
    }
    const m = /^([AD])\t(.+)$/.exec(line);
    if (!m || !commit) continue;
    const e = parseMigrationPath(m[2]);
    if (!e || e.direction !== "up") continue;
    const list = events.get(e.dir) ?? [];
    list.push({ commit, kind: m[1] === "A" ? "A" : "D", file: e.file, number: e.number });
    events.set(e.dir, list);
  }
  return { shallow, events };
}

/** A cached reader of one folder's up migration file names at a commit (`git ls-tree`). */
export function makeTreeReader(git) {
  const cache = new Map();
  return (commit, dir) => {
    const key = `${commit}:${dir}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const out = git(["ls-tree", "--name-only", "-z", commit, "--", `${dir}/`]).stdout;
    const names = new Set();
    for (const p of out.split("\0")) {
      const e = p ? parseMigrationPath(p) : null;
      if (e && e.direction === "up" && e.dir === dir) names.add(e.file);
    }
    cache.set(key, names);
    return names;
  };
}

/**
 * The applied set of ONE database, file by file (ACA-2851 r2 c2, CTO 29 Nov 2026, FIG-88): which of the release's up
 * files numbered at or below the highest applied version have run.
 *
 * Encore records one row in `schema_migrations` (the last version applied) and, on every roll, runs the files numbered
 * above it in order. So below the highest:
 *   - a RECORDED number has run. Its file is the deployed revision's file with that number when the deployed revision
 *     has one (another name with the same number is not the one that ran), else the release's only file with it (two
 *     release files sharing it: the record cannot say which, so neither counts);
 *   - when Encore recorded more than one version, the record is the whole set: a number it does not hold has not run;
 *   - otherwise (one row, Encore today) the HISTORY decides: a file has run unless some commit on the first-parent
 *     line of the release or of the deployed revision held a migration of this folder numbered above it and at most
 *     the highest, but not the file itself (it added that one without it, or deleted it). A roll of that commit moved
 *     the database past the file without running it, and Encore never goes back. With no such commit, every roll that
 *     moved past the file carried it, so it ran first.
 * @param {object} p
 * @param {Array} p.entries the release's files of this folder (inventory entries)
 * @param {Array} p.deployedEntries the deployed revision's files of this folder
 * @param {number[]} p.recorded the versions the environment recorded (ascending; the last is the highest)
 * @param {Array<{ commit: string, kind: "A" | "D", file: string, number: number }> | null} p.history this folder's
 *   events from revMigrationHistory, or null when the history is not available (nothing can be proven from it)
 * @param {(commit: string) => Set<string>} p.treeOf this folder's up file names at a commit
 * @returns {{ highest: number | null, applied: Array, unapplied: Array<{ entry: object, why: string }> }}
 */
export function appliedSet({ entries, deployedEntries, recorded, history, treeOf }) {
  const top = recorded.length ? recorded[recorded.length - 1] : null;
  const applied = [];
  const unapplied = [];
  if (top === null) return { highest: null, applied, unapplied };
  const ups = upFiles(entries);
  const depUps = upFiles(deployedEntries);
  const recordedSet = new Set(recorded);
  for (const e of ups) {
    if (e.number > top) continue;
    if (recordedSet.has(e.number)) {
      const depSame = depUps.filter((d) => d.number === e.number);
      const relSame = ups.filter((r) => r.number === e.number);
      if (depSame.length > 0) {
        if (depSame.some((d) => d.file === e.file)) applied.push(e);
        else
          unapplied.push({
            entry: e,
            why: `version ${e.number} that ran is ${depSame.map((d) => d.file).join(" / ")} (the deployed revision's), not this file`,
          });
      } else if (relSame.length === 1) applied.push(e);
      else
        unapplied.push({
          entry: e,
          why: `${relSame.length} release files share number ${e.number} and the record cannot say which ran`,
        });
      continue;
    }
    if (recorded.length > 1) {
      unapplied.push({ entry: e, why: `version ${e.number} is not among the recorded versions` });
      continue;
    }
    if (history === null) {
      unapplied.push({
        entry: e,
        why: "the git history is not available, so nothing proves it ran",
      });
      continue;
    }
    let witness = null;
    for (const ev of history) {
      if (ev.kind === "A" && ev.number > e.number && ev.number <= top) {
        if (!treeOf(ev.commit).has(e.file)) witness = { commit: ev.commit, held: ev.file };
      } else if (ev.kind === "D" && ev.file === e.file) {
        const above = [...treeOf(ev.commit)].find((f) => {
          const m = MIGRATION_FILE.exec(f);
          const n = m ? Number(m[1]) : -1;
          return n > e.number && n <= top;
        });
        if (above) witness = { commit: ev.commit, held: above };
      }
      if (witness) break;
    }
    if (witness)
      unapplied.push({
        entry: e,
        why: `commit ${witness.commit.slice(0, 10)} held ${witness.held} without it, so a roll of that commit moved past ${e.number} and skipped it`,
      });
    else applied.push(e);
  }
  return { highest: top, applied, unapplied };
}

/**
 * Deploy-time verdict (ACA-2851 r2 c2: the release against each database's APPLIED SET, file by file). For every
 * database of the release:
 *   - its applied versions could not be read → REFUSE (fails closed), unless the deployed revision does not declare
 *     that database at all (a new database: Encore creates it and runs every file);
 *   - schema_migrations marked dirty → REFUSE;
 *   - an up file numbered above the highest applied version passes: Encore runs it on this roll;
 *   - an up file at or below the highest that is in the applied set (appliedSet) passes: a roll forward after a
 *     rollback, or a retry after a roll that migrated and then failed, carries files that already ran;
 *   - an up file at or below the highest that is NOT in the applied set → REFUSE, naming service, file, why and the
 *     next free number (consecutive when a database has several): Encore would skip it.
 * An applied file the deployed revision holds with other content is a warning (an applied migration edited afterwards
 * never re-runs).
 * @param {object} p
 * @param {Array<{ name: string, dir: string, entries: Array }>} p.release
 * @param {Map | null} p.deployed the deployed revision's inventory (null: unknown → every database refused)
 * @param {Set<string>} p.deployedNames database names the deployed revision declares
 * @param {Map<string, { state: "read", version: number | null, dirty: boolean, versions?: number[] } | { state: "unreadable", reason: string }>} p.applied
 * @param {{ shallow: boolean, events: Map } | null} [p.history] revMigrationHistory of the release and the deployed
 *   revision (null or shallow: nothing is proven from history)
 * @param {(commit: string, dir: string) => Set<string>} [p.treeOf] makeTreeReader
 */
export function deployVerdict({
  release,
  deployed,
  deployedNames,
  applied,
  history = null,
  treeOf = () => new Set(),
}) {
  const refusals = [];
  const warnings = [];
  const notes = [];
  const sets = new Map();
  const usable = history && !history.shallow ? history : null;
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
    const recorded =
      Array.isArray(a.versions) && a.versions.length && a.versions.includes(a.version)
        ? a.versions
        : [a.version];
    const set = appliedSet({
      entries: db.entries,
      deployedEntries: dep,
      recorded,
      history: usable ? (usable.events.get(db.dir) ?? []) : null,
      treeOf: (commit) => treeOf(commit, db.dir),
    });
    sets.set(db.name, {
      applied: set.applied.map((e) => e.number),
      unapplied: set.unapplied.map((u) => u.entry.number),
    });
    let next = Math.max(a.version, top ?? 0) + 1;
    for (const u of set.unapplied) {
      refusals.push({
        db: db.name,
        service,
        file: u.entry.file,
        number: u.entry.number,
        applied: a.version,
        nextFree: next,
        reason: `${u.entry.file} (number ${u.entry.number}) is not in the applied set of ${db.name} (${u.why}) and is at or below the highest applied version ${a.version}: Encore would skip it`,
      });
      next += 1;
    }
    for (const e of set.applied) {
      const same = upFiles(dep).find((d) => d.file === e.file);
      if (same && same.blob && e.blob && same.blob !== e.blob)
        warnings.push(
          `${service}: ${e.file} was applied (version ${a.version}) and has changed since; the change never runs`,
        );
    }
    if (top !== null && a.version > top)
      warnings.push(
        `${service}: applied version ${a.version} is above the release's highest migration ${top} (a rollback?)`,
      );
  }
  return { ok: refusals.length === 0, refusals, warnings, notes, sets };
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
