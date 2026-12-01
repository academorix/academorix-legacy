// Academorix file contract:
// Purpose: proves the migration gates keep development's service keys on Window B's layout (ACA-2958 wb3, a land precondition: a wrong verdict could skip a migration): every database of this tree resolves its migrations folder to the service key development 35ac9f5f30 gave it, no two databases share a key, and a guard, gate or sweep judging a Window B tree against a revision of development's layout reads one service across the move (same order problems, same refusals) instead of two.
// Boundary: reads this repository's HEAD with read-only git; builds throwaway git repositories under the OS temp directory.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md; packages/academorix/cli/src/core/scripts/check/migration-order-lib.mjs (ACA-2851)
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { checkOrder } from "../../src/core/scripts/check/check-migration-order.mjs";
import {
  WINDOW_B_SERVICE_KEYS,
  byService,
  deployVerdict,
  inventory,
  layoutDirs,
  makeGit,
  makeTreeReader,
  mergeOrderProblems,
  resolveCommit,
  revDatabases,
  revDeclarations,
  revInventory,
  revMigrationHistory,
  serviceOf,
} from "../../src/core/scripts/check/migration-order-lib.mjs";
import { sweep } from "../../src/core/scripts/check/migration-sweep.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "../../../../..");

/** development 35ac9f5f30 (the final development Window B carries): database → the service key of its migrations folder. */
const DEVELOPMENT_SERVICE_KEYS = {
  activity: "platform/activity",
  ai: "platform/ai",
  assistant: "insights/assistant",
  attendance: "academy/attendance",
  audit: "platform/audit",
  calendar_sync: "academy/calendar-sync",
  commerce: "money/commerce",
  community: "comms/community",
  competition: "academy/competition",
  config: "platform/config",
  development: "coaching/development",
  documents: "care/documents",
  facilities: "academy/facilities",
  files: "platform/files",
  finance: "money/finance",
  forms: "platform/forms",
  frontdesk: "academy/front-desk",
  handshake: "oversight/handshake",
  iam: "platform/iam",
  identity: "platform/identity",
  marketing: "comms/marketing",
  mediaday: "coaching/mediaday",
  medical: "care/medical",
  messaging: "comms/messaging",
  notifications: "platform/notifications",
  ocr: "platform/ocr",
  onboarding: "platform/onboarding",
  oversight: "oversight/oversight",
  people: "academy/people",
  person_registry: "platform/person-registry",
  planner: "academy/planner",
  reports: "insights/reports",
  safety: "care/safety",
  scheduling: "academy/scheduling",
  settings: "platform/settings",
  showcase: "comms/showcase",
  structure: "academy/structure",
  studio: "coaching/studio",
  support: "platform/support",
  tenancy: "platform/tenancy",
  verification: "platform/verification",
  video_analysis: "coaching/video-analysis",
  wallet: "platform/wallet",
  wearables: "coaching/wearables",
  webhooks: "platform/webhooks",
  website: "platform/website",
  workforce: "academy/workforce",
};
const DEVELOPMENT = "35ac9f5f3073e0559570a109837e704f5f9443c4";

test("every database of this tree resolves its migrations folder to development's service key", () => {
  const git = makeGit({ cwd: repoRoot });
  const { databases, problems } = revDatabases(git, "HEAD");
  assert.deepEqual(problems, []);
  const keyOf = new Map(databases.map((d) => [d.name, serviceOf(d.dir)]));
  for (const [name, key] of Object.entries(DEVELOPMENT_SERVICE_KEYS))
    assert.equal(
      keyOf.get(name),
      key,
      `${name}: its folder must resolve to development's key ${key}`,
    );
  // a database added after development keeps a key of its own: no two databases share one
  const seen = new Map();
  for (const d of databases) {
    const key = serviceOf(d.dir);
    assert.equal(seen.get(key), undefined, `${d.name} and ${seen.get(key)} share the key ${key}`);
    seen.set(key, d.name);
    if (!(d.name in DEVELOPMENT_SERVICE_KEYS))
      assert.ok(
        !Object.values(DEVELOPMENT_SERVICE_KEYS).includes(key),
        `${d.name} (new) takes development's key ${key}`,
      );
    // the folder in either layout: a commit from before the move is read at development's folder
    assert.ok(layoutDirs(d.dir).includes(d.dir));
    assert.ok(layoutDirs(d.dir).includes(`services/${key}/migrations`));
  }
  // every entry of the move table names a folder this tree has
  const folders = new Set(databases.map((d) => d.dir));
  for (const folder of Object.keys(WINDOW_B_SERVICE_KEYS))
    assert.ok(folders.has(`services/${folder}/src/database/migrations`), folder);
});

test("development's own list, read live when git has 35ac9f5f30: the same keys, the same migration files in the same order", (t) => {
  const git = makeGit({ cwd: repoRoot });
  if (resolveCommit(git, DEVELOPMENT) !== DEVELOPMENT) {
    t.skip("this clone does not have development 35ac9f5f30");
    return;
  }
  const dev = revDatabases(git, DEVELOPMENT);
  assert.deepEqual(
    Object.fromEntries(dev.databases.map((d) => [d.name, serviceOf(d.dir)])),
    DEVELOPMENT_SERVICE_KEYS,
  );
  // every migration file development has is in the same service on this tree, in the same order
  const tip = byService(revInventory(git, "HEAD"));
  for (const [key, list] of byService(revInventory(git, DEVELOPMENT))) {
    const files = (tip.get(key) ?? []).map((e) => e.file);
    const want = list.map((e) => e.file);
    assert.deepEqual(
      files.filter((f) => want.includes(f)),
      want,
      `${key}: development's files, in order`,
    );
  }
});

test("serviceOf: either layout, and a moved service keeps development's key", () => {
  assert.equal(serviceOf("services/care/safety/migrations"), "care/safety");
  assert.equal(serviceOf("services/care/safety/src/database/migrations"), "care/safety");
  assert.equal(serviceOf("services/id/identity/src/database/migrations"), "platform/identity");
  assert.equal(serviceOf("services/platform/identity/migrations"), "platform/identity");
  assert.equal(serviceOf("services/new/svc/migrations"), "new/svc");
  assert.deepEqual(layoutDirs("services/platform/identity/migrations"), [
    "services/platform/identity/migrations",
    "services/id/identity/src/database/migrations",
  ]);
});

// ---- across the move: a throwaway repository whose history crosses from development's layout to Window B's ------------

const temps = [];
after(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});
const GIT_ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: tmpdir(),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};
const DB = (name) =>
  `export const db = new SQLDatabase("${name}", { migrations: "./migrations" });\n`;
const OLD = "services/platform/identity";
const NEW = "services/id/identity/src/database";

/** identity in development's layout with migrations `numbers`; `git`, `put`, `commit`, `move` helpers. */
function crossRepo(numbers) {
  const dir = mkdtempSync(join(tmpdir(), "migration-keys-"));
  temps.push(dir);
  const git = (...args) => {
    const r = spawnSync("git", args, { cwd: dir, encoding: "utf8", env: GIT_ENV });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const put = (path, body = "-- test\n") => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  };
  const commit = (msg) => {
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", msg);
    return git("rev-parse", "HEAD");
  };
  /** Window B's move: the database file and the folder to src/database/ under the new product folder. */
  const move = () => {
    mkdirSync(join(dir, NEW), { recursive: true });
    renameSync(join(dir, OLD, "db.ts"), join(dir, NEW, "database.ts"));
    renameSync(join(dir, OLD, "migrations"), join(dir, NEW, "migrations"));
  };
  git("init", "-q", "-b", "development");
  put(`${OLD}/db.ts`, DB("identity"));
  for (const n of numbers) put(`${OLD}/migrations/${n}_m${n}.up.sql`);
  return { dir, git, put, commit, move, reader: makeGit({ cwd: dir }) };
}

/** deployVerdict of `release` against `deployed` with identity's applied versions `versions`. */
function verdict(r, deployed, release, versions) {
  const rel = revDatabases(r.reader, release);
  assert.deepEqual(rel.problems, []);
  return deployVerdict({
    release: rel.databases,
    deployed: revInventory(r.reader, deployed),
    deployedNames: new Set(revDeclarations(r.reader, deployed).map((d) => d.name)),
    applied: new Map([
      ["identity", { state: "read", version: versions.at(-1), dirty: false, versions }],
    ]),
    history: revMigrationHistory(r.reader, [release, deployed]),
    treeOf: makeTreeReader(r.reader),
  });
}
const refused = (v) => v.refusals.map((x) => [x.service, x.file ?? null]);

test("across the move: the deployed revision in development's layout and the release in Window B's judge one database", () => {
  const r = crossRepo([1, 2, 3]);
  const deployed = r.commit("deployed: identity 1..3, development's layout");
  r.move();
  r.put(`${NEW}/migrations/4_m4.up.sql`);
  const release = r.commit("Window B's move, and 4");
  const v = verdict(r, deployed, release, [3]);
  assert.deepEqual(v.refusals, [], "the move itself refuses nothing; 4 is above the applied 3");
  assert.deepEqual(v.sets.get("identity"), { applied: [1, 2, 3], unapplied: [] });
});

test("across the move: a real skip before the move is still refused (the deployed 4 ran past 3b, a release carries 3b)", () => {
  const r = crossRepo([1, 2]);
  r.commit("1, 2");
  r.put(`${OLD}/migrations/4_m4.up.sql`);
  const deployed = r.commit("deployed: 4 before 3 exists (development's layout)");
  r.move();
  r.put(`${NEW}/migrations/3_late.up.sql`);
  const release = r.commit("Window B's move, and a late 3");
  const v = verdict(r, deployed, release, [4]);
  assert.deepEqual(refused(v), [["platform/identity", "3_late.up.sql"]]);
  assert.equal(v.refusals[0].nextFree, 5);
});

test("across the move: the merge-time gate and the sweep compare a Window B head with a base in development's layout", () => {
  const r = crossRepo([1, 18, 19]);
  const base = r.commit("development: identity 1, 18, 19");
  r.git("checkout", "-q", "-b", "window-b");
  r.move();
  r.put(`${NEW}/migrations/15_late.up.sql`);
  r.commit("Window B's move, and a 15 below 19");
  const problems = mergeOrderProblems({
    head: revInventory(r.reader, "HEAD"),
    mergeBase: revInventory(r.reader, base),
    baseTip: revInventory(r.reader, base),
  });
  assert.deepEqual(
    problems.map((p) => [p.service, p.file, p.highest, p.nextFree]),
    [["platform/identity", "15_late.up.sql", 19, 20]],
  );
  const out = checkOrder({ root: r.dir, base: "development", head: "HEAD", git: r.reader });
  assert.equal(out.code, 1);
  assert.match(out.lines[0], /platform\/identity: 15_late\.up\.sql \(number 15\)/);
  // the sweep over both: the moved files are one candidate each, the 15 is below the deployed 19
  const s = sweep({
    git: r.reader,
    base,
    deployed: base,
    revs: [{ label: "window-b", sha: r.git("rev-parse", "HEAD") }],
  });
  assert.deepEqual(s.duplicates, []);
  assert.deepEqual(
    s.below.map((b) => [b.service, b.file]),
    [["platform/identity", "15_late.up.sql"]],
  );
  // the same, as inventories: one service in either layout
  assert.deepEqual(
    [
      ...byService(
        inventory([`${OLD}/migrations/1_a.up.sql`, `${NEW}/migrations/2_b.up.sql`]),
      ).keys(),
    ],
    ["platform/identity"],
  );
});
