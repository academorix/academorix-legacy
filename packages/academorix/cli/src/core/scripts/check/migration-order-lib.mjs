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
import { createHash } from "node:crypto";
import { posix } from "node:path";

/** A file Encore reads as a migration: `<number>_<name>.up.sql` (or `.down.sql`). */
export const MIGRATION_FILE = /^(\d+)_[A-Za-z0-9_.-]+\.(up|down)\.sql$/;
/** A path straight inside a folder called `migrations` somewhere under services/. */
const IN_MIGRATIONS = /^services\/(?:[^/]+\/)*migrations\/[^/]+$/;

/**
 * One migration file from a repository path, or null when the path is not one.
 * @param {string} path repository path, e.g. services/care/safety/src/database/migrations/19_x.up.sql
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

/**
 * Window B (ACA-2841) moved every migrations folder to `services/<product>/<service>/src/database/migrations` and 27
 * services to another product folder. A database keeps development's service key across the move, so the merge-time
 * gate, the sweep and the deploy guard judge a Window B tree against a revision in development's layout (a deployed
 * commit, a merge-base, a first-parent history from before the move) as one service, exactly as development judged two
 * commits of its own layout. Window B's folder (between `services/` and `/src/database/migrations`) → development's
 * key; a folder not listed keeps its own path as its key. Checked against every database of the tree, by name, by
 * migration-service-keys.test.mjs (development 35ac9f5f30's 47 databases).
 */
export const WINDOW_B_SERVICE_KEYS = Object.freeze({
  "academorix/assistant": "insights/assistant",
  "academorix/attendance": "academy/attendance",
  "academorix/calendar-sync": "academy/calendar-sync",
  "academorix/development": "coaching/development",
  "academorix/marketing": "comms/marketing",
  "academorix/messaging": "comms/messaging",
  "academorix/onboarding": "platform/onboarding",
  "academorix/people": "academy/people",
  "academorix/reports": "insights/reports",
  "academorix/scheduling": "academy/scheduling",
  "academorix/structure": "academy/structure",
  "academorix/wearables": "coaching/wearables",
  "community/community": "comms/community",
  "competitions/competition": "academy/competition",
  "desk/front-desk": "academy/front-desk",
  "id/identity": "platform/identity",
  "id/person-registry": "platform/person-registry",
  "pay/commerce": "money/commerce",
  "pay/finance": "money/finance",
  "pay/wallet": "platform/wallet",
  "planner/planner": "academy/planner",
  "showcase/mediaday": "coaching/mediaday",
  "sites/website": "platform/website",
  "studio/studio": "coaching/studio",
  "venue/facilities": "academy/facilities",
  "vision/video-analysis": "coaching/video-analysis",
  "workforce/workforce": "academy/workforce",
});

/** development's key → Window B's folder (between `services/` and `/src/database/migrations`). */
const WINDOW_B_FOLDER_OF = new Map(
  Object.entries(WINDOW_B_SERVICE_KEYS).map(([folder, key]) => [key, folder]),
);
/** A Window B migrations folder: `services/<folder>/src/database/migrations`. */
const WINDOW_B_DIR = /^services\/(.+)\/src\/database\/migrations$/;

/**
 * A migration folder's service key, in either layout: `services/care/safety/migrations` (development) and
 * `services/care/safety/src/database/migrations` (Window B) → `care/safety`; a service Window B moved to another
 * product keeps development's key (`services/id/identity/src/database/migrations` → `platform/identity`).
 */
export function serviceOf(dir) {
  const wb = WINDOW_B_DIR.exec(dir);
  if (wb) return WINDOW_B_SERVICE_KEYS[wb[1]] ?? wb[1];
  return dir.replace(/^services\//, "").replace(/\/migrations$/, "");
}

/**
 * Every folder a migration folder's service keeps its files in, in either layout (the folder itself first): a commit
 * holds one of them, so reading all of them reads the service at any commit, before or after the move.
 * @param {string} dir
 * @returns {string[]}
 */
export function layoutDirs(dir) {
  const key = serviceOf(dir);
  return [
    ...new Set([
      dir,
      `services/${key}/migrations`,
      `services/${WINDOW_B_FOLDER_OF.get(key) ?? key}/src/database/migrations`,
    ]),
  ];
}

/**
 * An inventory (folder → files) keyed by service instead (serviceOf): the files of one service in either layout read
 * as one list. On a tree of one layout it is the inventory itself, keyed by service.
 * @param {Map<string, Array> | null | undefined} inv
 * @returns {Map<string, Array>}
 */
export function byService(inv) {
  const out = new Map();
  for (const [dir, list] of inv ?? []) {
    const key = serviceOf(dir);
    out.set(key, [...(out.get(key) ?? []), ...list]);
  }
  return out;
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
  // by service, so a base in development's layout and a head in Window B's compare one database (serviceOf)
  const mergeBaseOf = byService(mergeBase);
  const baseTipOf = byService(baseTip);
  for (const [dir, list] of head) {
    const key = serviceOf(dir);
    const base = [...(mergeBaseOf.get(key) ?? []), ...(baseTipOf.get(key) ?? [])];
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
  // by service, so a deployed tree in development's layout and candidates in Window B's compare one database
  const deployedOf = byService(deployed);
  const appliedOf = new Map([...applied].map(([d, v]) => [serviceOf(d), v]));
  for (const [dir, list] of candidates) {
    const dep = deployedOf.get(serviceOf(dir)) ?? [];
    const depTop = highest(dep);
    const app = applied.get(dir) ?? appliedOf.get(serviceOf(dir));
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
  const seq = new Map(); // event → its place in the log (newest first), to merge one service's folders in log order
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
    const ev = { commit, kind: m[1] === "A" ? "A" : "D", file: e.file, number: e.number };
    seq.set(ev, seq.size);
    list.push(ev);
    events.set(e.dir, list);
  }
  // the same events by service (serviceOf), in log order: a commit that deleted a file from one layout's folder and
  // added it to the other's (Window B's move) moved it, so that deletion is no deletion of the service's file
  const byServiceEvents = new Map();
  for (const [dir, list] of events) {
    const key = serviceOf(dir);
    byServiceEvents.set(key, [...(byServiceEvents.get(key) ?? []), ...list]);
  }
  for (const [key, list] of byServiceEvents) {
    const added = new Set(
      list.filter((ev) => ev.kind === "A").map((ev) => `${ev.commit}:${ev.file}`),
    );
    byServiceEvents.set(
      key,
      list
        .filter((ev) => ev.kind !== "D" || !added.has(`${ev.commit}:${ev.file}`))
        .sort((a, b) => seq.get(a) - seq.get(b)),
    );
  }
  return { shallow, events, byService: byServiceEvents };
}

/** A cached reader of one folder's up migration file names at a commit (`git ls-tree`). */
export function makeTreeReader(git) {
  const cache = new Map();
  return (commit, dir) => {
    const key = `${commit}:${dir}`;
    const hit = cache.get(key);
    if (hit) return hit;
    // the service's folder in either layout (layoutDirs): a commit from before Window B's move holds the old one
    const dirs = layoutDirs(dir);
    const out = git([
      "ls-tree",
      "--name-only",
      "-z",
      commit,
      "--",
      ...dirs.map((d) => `${d}/`),
    ]).stdout;
    const names = new Set();
    for (const p of out.split("\0")) {
      const e = p ? parseMigrationPath(p) : null;
      if (e && e.direction === "up" && dirs.includes(e.dir)) names.add(e.file);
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
  ledger = null,
  hashOf = () => null,
  confirmRecord = () => ({ status: "unknown", files: null }),
}) {
  const refusals = [];
  const warnings = [];
  const notes = [];
  const sets = new Map();
  const usable = history && !history.shallow ? history : null;
  const flagged = new Set();
  // by service (serviceOf), so a deployed revision in development's layout and a Window B release judge one database
  const deployedOf = deployed ? byService(deployed) : null;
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
    const dep = deployedOf.get(service) ?? [];
    const recorded =
      Array.isArray(a.versions) && a.versions.length && a.versions.includes(a.version)
        ? a.versions
        : [a.version];
    const inferred = appliedSet({
      entries: db.entries,
      deployedEntries: dep,
      recorded,
      history: usable
        ? usable.byService
          ? (usable.byService.get(service) ?? [])
          : (usable.events.get(db.dir) ?? [])
        : null,
      treeOf: (commit) => treeOf(commit, db.dir),
    });
    const view = ledger
      ? ledgerView({
          records: ledgerTimeline(ledger),
          trees: ledger.trees,
          name: db.name,
          confirm: (record) => confirmRecord(record, db.name),
        })
      : null;
    for (const n of view?.notes ?? []) notes.push(`${service}: ${n}`);
    const set = ledgerJudge({
      db: db.name,
      entries: db.entries,
      highest: a.version,
      inferred,
      view,
      hashOf,
    });
    for (const m of set.mismatches) {
      const key = `${m.record.id}:${db.name}`;
      if (flagged.has(key)) continue;
      flagged.add(key);
      refusals.push({
        db: db.name,
        service,
        reason: `ledger record #${m.record.id} (${m.record.sha.slice(0, 10)}, ${m.record.at}) does not match git at that commit for ${db.name}: its file list is not the commit's (a record written by something other than the deploy path, or a writer fault); the commit's own files are used instead`,
      });
    }
    sets.set(db.name, {
      applied: set.applied.map((e) => e.number),
      unapplied: set.unapplied.map((u) => u.entry.number),
      ...(set.summary ? { ledger: set.summary } : {}),
    });
    let next = Math.max(a.version, top ?? 0, set.ledgerTop ?? 0) + 1;
    for (const u of set.unapplied) {
      refusals.push({
        db: db.name,
        service,
        file: u.entry.file,
        number: u.entry.number,
        applied: a.version,
        nextFree: next,
        rule: u.rule,
        reason:
          u.rule === "ledger-conflict"
            ? `${u.entry.file} (number ${u.entry.number}, sha256 ${u.sha256 ?? "unknown"}) is not the file the ledger holds as number ${u.entry.number} of ${db.name}: ${u.why}; at or below the highest applied version ${a.version}, Encore never runs number ${u.entry.number} again`
            : `${u.entry.file} (number ${u.entry.number}) is not in the applied set of ${db.name} (${u.why}) and is at or below the highest applied version ${a.version}: Encore would skip it`,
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

// ---- the roll ledger (ACA-2851 r3, CTO Idris 29 Nov 2026, FIG-88) ----------------------------------------------------
//
// After every successful roll a deploy path appends one record to the environment's ledger (POST
// /internal/deploy/rolls, services/platform/config/src/modules/deploy/functions/deploy-ledger.ts): the commit that serves, and for every database the
// migration files it carries (name + SHA-256) with the applied version the server read from that database when it
// recorded. The guard reads the records (GET) and judges every release file numbered above a database's FIRST recorded
// version from them; at or below it (history older than the ledger) the git first-parent inference above still decides.

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sha256Hex = (text) => createHash("sha256").update(text, "utf8").digest("hex");

/**
 * One database's files → their digest: SHA-256 of `[["<file>", "<sha256>"], …]` sorted by file name (code points), as
 * compact JSON. The server's `treeDigest` (deploy-ledger.ts) computes the same; both test suites pin one vector.
 * @param {Array<{ file: string, sha256: string }>} files
 */
export function treeDigest(files) {
  const sorted = [...files].sort((a, b) => byCodePoint(a.file, b.file));
  return sha256Hex(JSON.stringify(sorted.map((f) => [f.file, f.sha256])));
}

/** A record's content digest as the writer sent it (the server's `contentDigest`): `[env, sha, writer, [[name, tree]]]`. */
export function rollDigest(env, sha, writer, databases) {
  const sorted = [...databases].sort((a, b) => byCodePoint(a.name, b.name));
  return sha256Hex(JSON.stringify([env, sha, writer, sorted.map((d) => [d.name, d.tree])]));
}

/**
 * Blob ids → SHA-256 of their contents (the exact bytes git stores), one `git cat-file --batch` for the blobs not seen
 * before. Throws when git does not have one.
 */
export function makeBlobHasher(git) {
  const cache = new Map();
  return (blobs) => {
    const want = [...new Set(blobs)].filter((b) => !cache.has(b));
    if (want.length) {
      const out = git(["cat-file", "--batch"], {
        input: `${want.join("\n")}\n`,
        buffer: true,
      }).stdout;
      let pos = 0;
      for (const b of want) {
        const nl = out.indexOf(0x0a, pos);
        const header = nl < 0 ? "" : out.subarray(pos, nl).toString("utf8");
        const m = /^([0-9a-f]{40,64}) blob (\d+)$/.exec(header);
        if (!m || m[1] !== b)
          throw new Error(`git cat-file: ${b.slice(0, 12)} is not a blob git has`);
        const size = Number(m[2]);
        cache.set(
          b,
          createHash("sha256")
            .update(out.subarray(nl + 1, nl + 1 + size))
            .digest("hex"),
        );
        pos = nl + 1 + size + 1;
      }
    }
    return new Map(blobs.map((b) => [b, cache.get(b)]));
  };
}

/**
 * Every database `rev` declares, with its up migration files (name, number, blob): what a ledger record of `rev`
 * holds. Problems: a declaration the reader cannot parse, a name declared twice.
 */
export function revLedgerDatabases(git, rev) {
  const inv = revInventory(git, rev);
  const problems = [];
  const byName = new Map();
  for (const d of revDeclarations(git, rev)) {
    if (d.unparsed) {
      problems.push(`${d.path}: a database declaration the ledger cannot read (${d.unparsed})`);
      continue;
    }
    if (byName.has(d.name)) {
      problems.push(`database name ${d.name} is declared twice`);
      continue;
    }
    byName.set(d.name, {
      name: d.name,
      dir: d.dir,
      files: upFiles(inv.get(d.dir)).map((e) => ({ file: e.file, number: e.number, blob: e.blob })),
    });
  }
  const databases = [...byName.values()].sort((a, b) => byCodePoint(a.name, b.name));
  return { databases, problems };
}

/** The number of an up migration file name, or null. */
function numberOf(file) {
  const m = MIGRATION_FILE.exec(file);
  return m ? Number(m[1]) : null;
}

/**
 * The records and the retired ones (ACA-2851 r4) in ledger order: a retired record is a `{ id, retired, databases }`
 * entry with no database, which `ledgerView` reads as a record that read nothing and that takes every earlier proof
 * away (never a refusal).
 */
export function ledgerTimeline(ledger) {
  const retired = (ledger.retired ?? []).map((r) => ({
    id: r.id,
    retired: r,
    databases: new Map(),
  }));
  return [...ledger.records, ...retired].sort((a, b) => a.id - b.id);
}

/**
 * The ledger's view of ONE database, from its records in ledger order (retired ones included, see `ledgerTimeline`):
 *   - `boundary`: the applied version of the first record that read it (a database with no migration yet counts 0).
 *     At or below it, history is older than the ledger (git inference decides); above it, the ledger;
 *   - `intervals`: every version the database moved past after the boundary, as (from, to] ranges, each owned by the
 *     record whose roll moved it: kind "roll" for the part the record's own files reach (Encore ran exactly that
 *     record's files numbered in the range), kind "unrecorded" when the movement cannot be the record's own roll (it
 *     went above the record's highest file, or a record in between could not read the database): something the
 *     ledger did not record (a failed roll that migrated, a path that writes no record) moved it, and git decides;
 *   - `entries`: number → every distinct (file, sha256) any record carried for this database (the hash rule);
 *   - `last`: the applied version of the last record that read it;
 *   - `restarted`: the id of the record at which the view last started again (a rebuilt database), else null.
 * An applied version that goes DOWN between two records (the database was rebuilt) starts the view again there.
 *
 * A record's env, sha, deploy id and applied versions are the server's own (it records only the build it serves);
 * only its file lists come from the writer. So for a record that moved the database, `confirm(record)` asks git for
 * the files that commit really carries: "match" or "mismatch" (git has the commit; its files are used either way, and
 * a mismatch is reported: the record was not written by the deploy path, or the writer is faulty), or "unknown" (git
 * does not have the commit: the record's own list is used, and it can then only add refusals, never prove "ran").
 */
export function ledgerView({
  records,
  trees,
  name,
  confirm = () => ({ status: "unknown", files: null }),
}) {
  let boundary = null;
  let first = null;
  let h = null;
  let pending = false;
  let intervals = [];
  let entries = new Map();
  let mismatches = [];
  let restarted = null;
  const notes = [];
  const add = (record, files) => {
    for (const f of files) {
      const n = numberOf(f.file);
      if (n === null) continue;
      const list = entries.get(n) ?? [];
      if (!list.some((e) => e.file === f.file && e.sha256 === f.sha256))
        list.push({ file: f.file, sha256: f.sha256, number: n, record });
      entries.set(n, list);
    }
  };
  for (const record of records) {
    if (record.retired) {
      // ACA-2851 r4: a retired record takes proofs away and never adds one. Nothing it says is used (no files, no
      // applied version, no mismatch): it reads like a record that could not read the database, so the next record's
      // movement is "unrecorded" (git decides that range). No proof that a file ran survives it: every range recorded
      // before it keeps its power to REFUSE (a roll that moved past a number without a file for it) but loses its power
      // to prove a file ran (`confirmed: false`: git decides those files). What the other records hold for the hash
      // rule, and their mismatches, stay. So after a retire every file that passes is one git history alone passes or
      // one a remaining, git-confirmed record later than every retire proves, exactly as before the retire; and every
      // refusal a range before the first retire made stays (packages/academorix/cli/__tests__/ci/migration-retire.test.mjs proves both over
      // generated ledgers).
      intervals = intervals.map((iv) => ({ ...iv, confirmed: false, beforeRetire: true }));
      pending = true;
      continue;
    }
    const d = record.databases.get(name);
    if (!d) continue;
    const files = trees.get(d.tree) ?? [];
    const stamped = d.state === "read" && !d.dirty;
    const a = stamped ? (d.applied ?? 0) : null;
    if (a !== null && h !== null && a < h) {
      notes.push(
        `ledger record #${record.id} read applied version ${a} after ${h} (the database was rebuilt?): the ledger for ${name} starts again there`,
      );
      boundary = null;
      first = null;
      h = null;
      pending = false;
      intervals = [];
      entries = new Map();
      mismatches = [];
      restarted = record.id;
    }
    add(record, files);
    if (a === null) {
      pending = true;
      continue;
    }
    if (h === null) {
      boundary = a;
      first = record;
      h = a;
      pending = false;
      continue;
    }
    if (a > h) {
      const c = confirm(record);
      const confirmed = c.status === "match" || c.status === "mismatch";
      const own = confirmed && c.files ? c.files : files;
      if (confirmed && c.files) add(record, c.files);
      if (c.status === "mismatch") mismatches.push(record);
      const tops = own.map((f) => numberOf(f.file)).filter((n) => n !== null);
      const top = tops.length ? Math.max(...tops) : -1;
      const owned = { record, files: own, confirmed };
      if (pending) intervals.push({ from: h, to: a, kind: "unrecorded", ...owned });
      else {
        if (top > h) intervals.push({ from: h, to: Math.min(a, top), kind: "roll", ...owned });
        if (a > Math.max(h, top))
          intervals.push({ from: Math.max(h, top), to: a, kind: "unrecorded", ...owned });
      }
      h = a;
    }
    pending = false;
  }
  return { boundary, first, last: h, pending, intervals, entries, mismatches, notes, restarted };
}

/**
 * The applied set of ONE database with the ledger (ACA-2851 r3): every release up file numbered at or below the highest
 * applied version, judged in this order:
 *   1. hash rule (N2): the ledger holds this number with another file name or another SHA-256 → NOT applied (Encore
 *      ran at most one file per number, and once past it never runs that number again);
 *   2. at or below the ledger's boundary (or no ledger for this database): the git inference (`inferred`, r2);
 *   3. inside a "roll" range: the owning roll's files (git's, when git has its commit) have no file with this number →
 *      NOT applied (that roll moved past it running nothing); they hold this exact file → applied, but ONLY when git
 *      confirmed them (`confirmed`); a record git cannot confirm proves nothing: git inference decides;
 *   4. inside an "unrecorded" range or above the last record (the tail): git inference.
 * So a record can only add refusals unless git confirms it: an extra record never lets an unapplied file pass.
 */
export function ledgerJudge({ db, entries, highest: top, inferred, view, hashOf }) {
  const applied = [];
  const unapplied = [];
  const inferredApplied = new Set(inferred.applied);
  const inferredWhy = new Map(inferred.unapplied.map((u) => [u.entry, u.why]));
  const byInference = (e, how) => {
    if (inferredApplied.has(e)) applied.push(e);
    else unapplied.push({ entry: e, why: inferredWhy.get(e) ?? how, rule: "history" });
  };
  // A database rebuilt after the last record (applied below it) makes the ledger stale for it: not used at all.
  const stale = view !== null && view.last !== null && top < view.last;
  const known = view !== null && !stale ? view.entries : new Map();
  const usable = view !== null && !stale && view.boundary !== null ? view : null;
  let ledgerTop = null;
  for (const n of known.keys()) ledgerTop = Math.max(ledgerTop ?? 0, n);
  for (const e of upFiles(entries)) {
    if (e.number > top) continue;
    const sha256 = hashOf(e);
    const others = (known.get(e.number) ?? []).filter(
      (l) => l.file !== e.file || sha256 === null || l.sha256 !== sha256,
    );
    if (others.length) {
      unapplied.push({
        entry: e,
        sha256,
        rule: "ledger-conflict",
        why: others
          .map(
            (l) =>
              `the ledger holds ${l.file} (sha256 ${l.sha256}), rolled with ${l.record.sha.slice(0, 10)} (ledger #${l.record.id}, ${l.record.at})`,
          )
          .join("; "),
      });
      continue;
    }
    if (usable === null || e.number <= usable.boundary) {
      byInference(e, "no ledger proof");
      continue;
    }
    const iv = usable.intervals.find((i) => e.number > i.from && e.number <= i.to);
    if (!iv || iv.kind !== "roll") {
      byInference(e, "moved by a roll the ledger did not record");
      continue;
    }
    if (!iv.files.some((f) => numberOf(f.file) === e.number)) {
      unapplied.push({
        entry: e,
        rule: "ledger-skip",
        why: `roll ${iv.record.sha.slice(0, 10)} (ledger #${iv.record.id}, ${iv.record.at}) moved ${db} from ${iv.from} to ${iv.to} without a file numbered ${e.number}, so Encore will never run one`,
      });
      continue;
    }
    if (iv.confirmed) applied.push(e);
    else
      byInference(
        e,
        iv.beforeRetire
          ? "a later ledger record is retired, so this range proves no file ran"
          : "the ledger record is not confirmed by git",
      );
  }
  let summary = null;
  if (stale)
    summary = {
      ignored: `applied version ${top} is below the ledger's last ${view.last} (rebuilt after the last record?)`,
    };
  else if (usable !== null) {
    const unrecorded = [];
    for (const i of usable.intervals)
      if (i.kind === "unrecorded") for (let n = i.from + 1; n <= i.to; n++) unrecorded.push(n);
    for (let n = usable.last + 1; n <= top; n++) unrecorded.push(n);
    summary = {
      boundary: usable.boundary,
      firstId: usable.first.id,
      firstSha: usable.first.sha,
      firstAt: usable.first.at,
      last: usable.last,
      unrecorded,
    };
  }
  const mismatches = usable ? usable.mismatches.map((record) => ({ record })) : [];
  return { highest: top, applied, unapplied, mismatches, ledgerTop, summary };
}

/** The real git reader: plain `git`, optionally against `gitDir`. Read-only subcommands only are ever passed. */
export function makeGit({ gitDir, cwd } = {}) {
  return (args, { allowFail = false, input, buffer = false } = {}) => {
    const full = gitDir ? ["--git-dir", gitDir, ...args] : args;
    const r = spawnSync("git", full, {
      cwd,
      encoding: buffer ? undefined : "utf8",
      input,
      maxBuffer: 512 * 1024 * 1024,
    });
    const status = r.error ? 127 : (r.status ?? 128);
    if (status !== 0 && !allowFail)
      throw new Error(
        `git ${args[0]} failed: ${String(r.error?.message ?? r.stderr ?? "")
          .trim()
          .slice(0, 300)}`,
      );
    return { status, stdout: r.stdout ?? (buffer ? Buffer.alloc(0) : "") };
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
