// Migration order (ACA-2851): the merge-time gate and the sweep, on fixtures (duplicate; below development; below
// deployed / applied; fine), in throwaway git repositories (no global or system git config, so no hooks and no
// signing). The deploy guard has its own file: migration-deploy-guard.test.mjs.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { checkOrder } from "../../src/core/scripts/check/check-migration-order.mjs";
import {
  appliedSet,
  belowDeployed,
  deployVerdict,
  findDuplicates,
  inventory,
  makeGit,
  makeTreeReader,
  mapDatabases,
  mergeOrderProblems,
  parseDeclaration,
  parseMigrationPath,
  ranges,
  revDatabases,
  revMigrationHistory,
} from "../../src/core/scripts/check/migration-order-lib.mjs";
import { report, sweep } from "../../src/core/scripts/check/migration-sweep.mjs";

const here = dirname(fileURLToPath(import.meta.url));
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

/** A throwaway repository with helpers. */
function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), "migration-order-"));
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
  const rm = (path) => rmSync(join(dir, path));
  const commit = (msg) => {
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", msg);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "development");
  return { dir, git, put, rm, commit };
}

/** A service with a database and migrations 1..n, in Window B's layout (`<svc>/src/database/`). */
function service(repo, svc, db, numbers) {
  repo.put(
    `services/${svc}/src/database/database.ts`,
    `export const db = new SQLDatabase("${db}", { migrations: "./migrations" });\n`,
  );
  for (const n of numbers) repo.put(`services/${svc}/src/database/migrations/${n}_m${n}.up.sql`);
}

// ---- pure parts -------------------------------------------------------------------------------------------------

test("parses migration paths: only files straight inside a migrations folder under services/", () => {
  assert.deepEqual(
    parseMigrationPath("services/care/safety/src/database/migrations/19_paper.up.sql", "abc"),
    {
      path: "services/care/safety/src/database/migrations/19_paper.up.sql",
      dir: "services/care/safety/src/database/migrations",
      file: "19_paper.up.sql",
      number: 19,
      direction: "up",
      blob: "abc",
    },
  );
  assert.equal(parseMigrationPath("services/care/safety/src/database/migrations/README.md"), null);
  assert.equal(parseMigrationPath("services/x/node_modules/y/migrations/1_a.up.sql"), null);
  assert.equal(parseMigrationPath("apps/x/migrations/1_a.up.sql"), null);
  assert.equal(
    parseMigrationPath("services/care/safety/src/database/migrations/sub/1_a.up.sql"),
    null,
  );
});

test("fixture duplicate: two files with one number in one folder (up and down counted apart)", () => {
  const inv = inventory([
    "services/care/safety/src/database/migrations/15_a.up.sql",
    "services/care/safety/src/database/migrations/15_b.up.sql",
    "services/care/safety/src/database/migrations/15_a.down.sql",
    "services/care/safety/src/database/migrations/16_c.up.sql",
  ]);
  assert.deepEqual(findDuplicates(inv), [
    {
      kind: "duplicate",
      dir: "services/care/safety/src/database/migrations",
      service: "care/safety",
      number: 15,
      direction: "up",
      files: ["15_a.up.sql", "15_b.up.sql"],
    },
  ]);
});

test("fixture below development: an added file at or below the base's highest is a problem, above is fine", () => {
  const base = inventory([
    "services/care/safety/src/database/migrations/1_a.up.sql",
    "services/care/safety/src/database/migrations/19_s.up.sql",
  ]);
  const head = inventory([
    "services/care/safety/src/database/migrations/1_a.up.sql",
    "services/care/safety/src/database/migrations/19_s.up.sql",
    "services/care/safety/src/database/migrations/15_late.up.sql",
    "services/care/safety/src/database/migrations/19_twin.up.sql",
    "services/care/safety/src/database/migrations/20_next.up.sql",
    "services/new/svc/migrations/1_first.up.sql",
  ]);
  const problems = mergeOrderProblems({ head, mergeBase: base, baseTip: base });
  assert.deepEqual(
    problems.map((p) => [p.service, p.file, p.highest, p.nextFree]),
    [
      ["care/safety", "15_late.up.sql", 19, 21],
      ["care/safety", "19_twin.up.sql", 19, 21],
    ],
  );
});

test("the base tip counts too: development moved on after the branch was cut", () => {
  const mergeBase = inventory(["services/a/migrations/1_a.up.sql"]);
  const baseTip = inventory([
    "services/a/migrations/1_a.up.sql",
    "services/a/migrations/2_landed.up.sql",
  ]);
  const head = inventory([
    "services/a/migrations/1_a.up.sql",
    "services/a/migrations/2_mine.up.sql",
  ]);
  assert.equal(mergeOrderProblems({ head, mergeBase, baseTip }).length, 1);
  // A file the base tip already holds (same path) is not "added".
  const same = inventory([
    "services/a/migrations/1_a.up.sql",
    "services/a/migrations/2_landed.up.sql",
  ]);
  assert.deepEqual(mergeOrderProblems({ head: same, mergeBase, baseTip }), []);
});

test("fixture fine: only additions above the highest, down files never count", () => {
  const base = inventory(["services/a/migrations/3_c.up.sql"]);
  const head = inventory([
    "services/a/migrations/3_c.up.sql",
    "services/a/migrations/4_d.up.sql",
    "services/a/migrations/2_x.down.sql",
  ]);
  assert.deepEqual(mergeOrderProblems({ head, mergeBase: base, baseTip: base }), []);
});

test("fixture below deployed (sweep model): candidates the deployed tree lacks, at or below its highest or applied version", () => {
  const deployed = inventory([
    "services/care/safety/src/database/migrations/19_s.up.sql",
    "services/b/migrations/2_b.up.sql",
  ]);
  const candidates = inventory([
    "services/care/safety/src/database/migrations/19_s.up.sql",
    "services/care/safety/src/database/migrations/15_late.up.sql",
    "services/care/safety/src/database/migrations/20_ok.up.sql",
    "services/b/migrations/3_b.up.sql",
  ]);
  const applied = new Map([["services/b/migrations", 4]]);
  assert.deepEqual(
    belowDeployed({ candidates, deployed, applied }).map((b) => [
      b.service,
      b.file,
      b.deployedHighest,
      b.applied,
    ]),
    [
      ["b", "3_b.up.sql", 2, 4],
      ["care/safety", "15_late.up.sql", 19, null],
    ],
  );
});

// ---- the applied set, file by file (round 2, wave c2) -----------------------------------------------------------

const SAFETY = "services/care/safety/src/database/migrations";
/** Inventory entries of the safety folder for these numbers (files `<n>_m<n>.up.sql`). */
const safety = (numbers, extra = []) =>
  inventory([
    ...numbers.map((n) => `${SAFETY}/${n}_m${n}.up.sql`),
    ...extra.map((f) => `${SAFETY}/${f}`),
  ]).get(SAFETY) ?? [];
const upTo = (n) => Array.from({ length: n }, (_, i) => i + 1);
/** A fake history: commits (newest first, as git log lists them) with the safety folder's numbers at each. */
function fakeHistory(commits) {
  const trees = new Map(
    commits.map((c) => [c.id, new Set(c.tree.map((n) => `${n}_m${n}.up.sql`))]),
  );
  const events = [];
  for (const c of commits) {
    for (const n of c.added ?? [])
      events.push({ commit: c.id, kind: "A", file: `${n}_m${n}.up.sql`, number: n });
    for (const n of c.deleted ?? [])
      events.push({ commit: c.id, kind: "D", file: `${n}_m${n}.up.sql`, number: n });
  }
  return { events, treeOf: (id) => trees.get(id) ?? new Set() };
}
const numbersOf = (r) => ({
  applied: r.applied.map((e) => e.number),
  unapplied: r.unapplied.map((u) => u.entry.number),
});

test("ranges: sorted numbers as compact runs", () => {
  assert.equal(ranges([]), "");
  assert.equal(ranges([19, 1, 2, 3, 5, 7, 8, 8]), "1-3, 5, 7-8, 19");
  assert.equal(ranges([4]), "4");
});

test("applied set, rollback: 19 recorded, 19 came in alone after 16, 17 and 18 after it: 17 and 18 unapplied, 19 applied", () => {
  const h = fakeHistory([
    { id: "c", tree: upTo(19), added: [17, 18] },
    { id: "b", tree: [...upTo(16), 19], added: [19] },
    { id: "a", tree: upTo(16), added: upTo(16) },
  ]);
  const r = appliedSet({
    entries: safety(upTo(19)),
    deployedEntries: safety(upTo(16)),
    recorded: [19],
    history: h.events,
    treeOf: h.treeOf,
  });
  assert.deepEqual(numbersOf(r), { applied: [...upTo(16), 19], unapplied: [17, 18] });
  assert.match(
    r.unapplied[0].why,
    /^commit b held 19_m19\.up\.sql without it, so a roll of that commit moved past 17 and skipped it$/,
  );
  assert.equal(r.highest, 19);
});

test("applied set, retry after migrate-then-fail: 17..19 arrived together (or in order): all applied", () => {
  for (const commits of [
    [
      { id: "c", tree: upTo(19), added: [17, 18, 19] },
      { id: "a", tree: upTo(16), added: upTo(16) },
    ],
    [
      { id: "d", tree: upTo(19), added: [19] },
      { id: "c", tree: upTo(18), added: [18] },
      { id: "b", tree: upTo(17), added: [17] },
      { id: "a", tree: upTo(16), added: upTo(16) },
    ],
  ]) {
    const h = fakeHistory(commits);
    const r = appliedSet({
      entries: safety(upTo(19)),
      deployedEntries: safety(upTo(16)),
      recorded: [19],
      history: h.events,
      treeOf: h.treeOf,
    });
    assert.deepEqual(numbersOf(r), { applied: upTo(19), unapplied: [] });
  }
});

test("applied set, real skip: the deployed 19 ran past 17; a 17 added under it is unapplied", () => {
  const h = fakeHistory([
    { id: "e", tree: [...upTo(17), 19], added: [17] },
    { id: "d", tree: [...upTo(16), 19], added: [19] },
    { id: "a", tree: upTo(16), added: upTo(16) },
  ]);
  const r = appliedSet({
    entries: safety([...upTo(17), 19]),
    deployedEntries: safety([...upTo(16), 19]),
    recorded: [19],
    history: h.events,
    treeOf: h.treeOf,
  });
  assert.deepEqual(numbersOf(r).unapplied, [17]);
});

test("applied set: files above the highest are not judged; a deleted-then-restored file is unproven", () => {
  const h = fakeHistory([
    { id: "c", tree: upTo(18), added: [17] },
    { id: "b", tree: [...upTo(16), 18], deleted: [17] },
    { id: "a", tree: upTo(18), added: upTo(18) },
  ]);
  const r = appliedSet({
    entries: safety(upTo(20)),
    deployedEntries: safety([...upTo(16), 18]),
    recorded: [18],
    history: h.events,
    treeOf: h.treeOf,
  });
  assert.deepEqual(numbersOf(r), { applied: [...upTo(16), 18], unapplied: [17] });
  assert.match(r.unapplied[0].why, /commit b held 18_m18\.up\.sql without it/);
});

test("applied set: the recorded number belongs to the deployed file; two release files sharing it are both unproven", () => {
  const dup = appliedSet({
    entries: safety([1, 19], ["19_other.up.sql"]),
    deployedEntries: safety([1, 19]),
    recorded: [19],
    history: [],
    treeOf: () => new Set(),
  });
  assert.deepEqual(
    dup.unapplied.map((u) => [u.entry.file, u.why]),
    [
      [
        "19_other.up.sql",
        "version 19 that ran is 19_m19.up.sql (the deployed revision's), not this file",
      ],
    ],
  );
  const twins = appliedSet({
    entries: safety([1, 19], ["19_other.up.sql"]),
    deployedEntries: safety([1]),
    recorded: [19],
    history: [],
    treeOf: () => new Set(),
  });
  assert.deepEqual(
    twins.unapplied.map((u) => u.entry.file),
    ["19_m19.up.sql", "19_other.up.sql"],
  );
  assert.match(twins.unapplied[0].why, /2 release files share number 19/);
});

test("applied set: a full record is the set; no history proves nothing; nothing recorded judges nothing", () => {
  const full = appliedSet({
    entries: safety(upTo(19)),
    deployedEntries: safety(upTo(16)),
    recorded: [...upTo(16), 19],
    history: [],
    treeOf: () => new Set(),
  });
  assert.deepEqual(numbersOf(full).unapplied, [17, 18]);
  assert.match(full.unapplied[0].why, /version 17 is not among the recorded versions/);
  const blind = appliedSet({
    entries: safety(upTo(3)),
    deployedEntries: safety(upTo(3)),
    recorded: [3],
    history: null,
    treeOf: () => new Set(),
  });
  assert.deepEqual(numbersOf(blind), { applied: [3], unapplied: [1, 2] });
  assert.match(blind.unapplied[0].why, /the git history is not available/);
  const none = appliedSet({
    entries: safety(upTo(3)),
    deployedEntries: [],
    recorded: [],
    history: [],
    treeOf: () => new Set(),
  });
  assert.deepEqual(numbersOf(none), { applied: [], unapplied: [] });
});

test("deploy verdict: consecutive next free numbers per database; a shallow history proves nothing", () => {
  const h = fakeHistory([
    { id: "c", tree: upTo(19), added: [17, 18] },
    { id: "b", tree: [...upTo(16), 19], added: [19] },
    { id: "a", tree: upTo(16), added: upTo(16) },
  ]);
  const release = [{ name: "safety", dir: SAFETY, entries: safety(upTo(19)) }];
  const deployed = new Map([[SAFETY, safety(upTo(16))]]);
  const applied = new Map([
    ["safety", { state: "read", version: 19, dirty: false, versions: [19] }],
  ]);
  const args = { release, deployed, deployedNames: new Set(["safety"]), applied };
  const v = deployVerdict({
    ...args,
    history: { shallow: false, events: new Map([[SAFETY, h.events]]) },
    treeOf: (c) => h.treeOf(c),
  });
  assert.deepEqual(
    v.refusals.map((r) => [r.file, r.nextFree]),
    [
      ["17_m17.up.sql", 20],
      ["18_m18.up.sql", 21],
    ],
  );
  assert.deepEqual(v.sets.get("safety"), { applied: [...upTo(16), 19], unapplied: [17, 18] });
  const shallow = deployVerdict({
    ...args,
    history: { shallow: true, events: new Map([[SAFETY, h.events]]) },
    treeOf: (c) => h.treeOf(c),
  });
  assert.equal(shallow.refusals.length, 18, "1..18 cannot be proven without the full history");
});

test("history is the first-parent line: a side-branch commit that held 19 before 17 landed is not a skip", () => {
  const repo = makeRepo();
  service(repo, "care/safety", "safety", upTo(16));
  repo.commit("1..16");
  repo.git("checkout", "-q", "-b", "side");
  repo.put(`${SAFETY}/19_m19.up.sql`);
  const sideOnly = repo.commit("side: 19 before 17 exists");
  repo.git("checkout", "-q", "development");
  repo.put(`${SAFETY}/17_m17.up.sql`);
  repo.put(`${SAFETY}/18_m18.up.sql`);
  repo.commit("17, 18");
  repo.git("merge", "-q", "--no-ff", "-m", "merge side", "side");
  const tip = repo.git("rev-parse", "HEAD");
  const git = makeGit({ cwd: repo.dir });
  const hist = revMigrationHistory(git, [tip]);
  assert.equal(hist.shallow, false);
  const events = hist.events.get(SAFETY) ?? [];
  assert.equal(
    events.some((e) => e.commit === sideOnly),
    false,
    "the side commit is not on the line",
  );
  assert.ok(
    events.some((e) => e.commit === tip && e.file === "19_m19.up.sql"),
    "the merge adds 19 to the line",
  );
  const treeOf = makeTreeReader(git);
  const r = appliedSet({
    entries: safety(upTo(19)),
    deployedEntries: safety(upTo(16)),
    recorded: [19],
    history: events,
    treeOf: (c) => treeOf(c, SAFETY),
  });
  assert.deepEqual(numbersOf(r).unapplied, []);
  // Rolled from the side branch itself (it is then the deployed revision's line), the same 17 and 18 are skips.
  const fromSide = revMigrationHistory(git, [tip, sideOnly]).events.get(SAFETY) ?? [];
  const s = appliedSet({
    entries: safety(upTo(19)),
    deployedEntries: safety([...upTo(16), 19]),
    recorded: [19],
    history: fromSide,
    treeOf: (c) => treeOf(c, SAFETY),
  });
  assert.deepEqual(numbersOf(s).unapplied, [17, 18]);
});

test("database declarations map folders to names; an unmapped or doubly claimed folder is a problem", () => {
  assert.deepEqual(
    parseDeclaration(
      "services/care/safety/src/database/database.ts",
      'export const db = new SQLDatabase("safety", { migrations: "./migrations" });',
    ),
    {
      path: "services/care/safety/src/database/database.ts",
      name: "safety",
      dir: "services/care/safety/src/database/migrations",
    },
  );
  assert.equal(
    parseDeclaration("services/x/db.ts", 'const t = SQLDatabase.named("tenancy");'),
    null,
  );
  assert.ok(parseDeclaration("services/x/db.ts", "new SQLDatabase(name, opts)").unparsed);
  const inv = inventory(["services/a/migrations/1_a.up.sql", "services/b/migrations/1_b.up.sql"]);
  const { databases, problems } = mapDatabases(inv, [
    parseDeclaration("services/a/db.ts", 'new SQLDatabase("a", { migrations: "./migrations" })'),
    parseDeclaration("services/c/db.ts", "new SQLDatabase(dynamic)"),
  ]);
  assert.deepEqual(
    databases.map((d) => d.name),
    ["a"],
  );
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^b: no `new SQLDatabase/);
  assert.match(problems[0], /unread declarations: services\/c\/db\.ts/);
});

test("every migration folder of this repository maps to exactly one database", () => {
  const repoRoot = join(here, "../../../../..");
  const git = makeGit({ cwd: repoRoot });
  const head = git(["rev-parse", "HEAD"]).stdout.trim();
  const { databases, problems } = revDatabases(git, head);
  assert.deepEqual(problems, []);
  assert.ok(databases.length >= 40, `${databases.length} databases`);
  assert.ok(
    databases.some(
      (d) => d.name === "safety" && d.dir === "services/care/safety/src/database/migrations",
    ),
  );
});

// ---- the merge-time gate, end to end ----------------------------------------------------------------------------

/** development with safety 1..19; a branch cut from it. */
function gateRepo() {
  const r = makeRepo();
  service(r, "care/safety", "safety", [1, 18, 19]);
  service(r, "academorix/marketing", "marketing", [50]);
  const base = r.commit("development");
  return { r, base };
}

test("gate: a branch adding safety 15 below development's 19 fails, naming file, highest and the next free number", () => {
  const { r } = gateRepo();
  r.git("checkout", "-q", "-b", "feat/x");
  r.put("services/care/safety/src/database/migrations/15_paper_consent.up.sql");
  r.commit("feat");
  const out = checkOrder({
    root: r.dir,
    base: "development",
    head: "HEAD",
    git: makeGit({ cwd: r.dir }),
  });
  assert.equal(out.code, 1);
  assert.match(
    out.lines[0],
    /care\/safety: 15_paper_consent\.up\.sql \(number 15\) is at or below development's highest \(19\)/,
  );
  assert.match(out.lines[0], /Renumber it to 20 or above/);
});

test("gate: duplicate of development's highest (the same next number taken twice) fails", () => {
  const { r } = gateRepo();
  r.git("checkout", "-q", "-b", "feat/twin");
  r.put("services/care/safety/src/database/migrations/19_other.up.sql");
  r.commit("twin");
  const out = checkOrder({
    root: r.dir,
    base: "development",
    head: "HEAD",
    git: makeGit({ cwd: r.dir }),
  });
  assert.equal(out.code, 1);
  assert.match(out.lines.join("\n"), /19_other\.up\.sql \(number 19\)/);
});

test("gate: development moved on after the branch was cut (two lanes took 20): the base tip catches it", () => {
  const { r } = gateRepo();
  r.git("checkout", "-q", "-b", "feat/late");
  r.put("services/care/safety/src/database/migrations/20_mine.up.sql");
  r.commit("mine");
  r.git("checkout", "-q", "development");
  r.put("services/care/safety/src/database/migrations/20_landed.up.sql");
  r.commit("landed");
  r.git("checkout", "-q", "feat/late");
  const out = checkOrder({
    root: r.dir,
    base: "development",
    head: "HEAD",
    git: makeGit({ cwd: r.dir }),
  });
  assert.equal(out.code, 1);
  assert.match(
    out.lines.join("\n"),
    /20_mine\.up\.sql \(number 20\) is at or below development's highest \(20\)/,
  );
});

test("gate fine: additions above the highest, a new database, and the working tree (uncommitted) all pass", () => {
  const { r } = gateRepo();
  r.git("checkout", "-q", "-b", "feat/ok");
  r.put("services/care/safety/src/database/migrations/20_next.up.sql");
  service(r, "care/newdb", "newdb", [1, 2]);
  r.commit("ok");
  const committed = checkOrder({
    root: r.dir,
    base: "development",
    head: "HEAD",
    git: makeGit({ cwd: r.dir }),
  });
  assert.equal(committed.code, 0, committed.lines.join("\n"));
  // The working tree is the default head: an uncommitted file below the base fails before it is ever committed.
  r.put("services/academorix/marketing/src/database/migrations/49_early.up.sql");
  const wt = checkOrder({ root: r.dir, base: "development", git: makeGit({ cwd: r.dir }) });
  assert.equal(wt.code, 1);
  assert.match(wt.lines[0], /comms\/marketing: 49_early\.up\.sql/);
});

test("gate: MIGRATION_ORDER_BASE names a train base; development itself always passes against itself", () => {
  const { r, base } = gateRepo();
  const same = checkOrder({
    root: r.dir,
    head: "HEAD",
    env: { MIGRATION_ORDER_BASE: base },
    git: makeGit({ cwd: r.dir }),
  });
  assert.equal(same.code, 0, same.lines.join("\n"));
  assert.match(same.lines[0], /ok \(2 migration folders/);
});

test("gate fails closed: no base it can resolve, or no merge-base, is a failure, never a pass", () => {
  const { r } = gateRepo();
  const none = checkOrder({
    root: r.dir,
    head: "HEAD",
    env: {},
    base: "origin/nowhere",
    git: makeGit({ cwd: r.dir }),
  });
  assert.equal(none.code, 1);
  assert.match(none.lines[0], /cannot resolve a base \(tried origin\/nowhere\)/);
  // Default candidates when nothing is given: origin/development, then development (present here).
  const dflt = checkOrder({ root: r.dir, head: "HEAD", env: {}, git: makeGit({ cwd: r.dir }) });
  assert.equal(dflt.code, 0, dflt.lines.join("\n"));
  // An unrelated history: no merge-base.
  r.git("checkout", "-q", "--orphan", "island");
  r.git("rm", "-q", "-r", "--cached", ".");
  r.put("services/care/safety/src/database/migrations/2_island.up.sql");
  r.git("add", "services/care/safety/src/database/migrations/2_island.up.sql");
  r.git("commit", "-q", "-m", "island");
  const orphan = checkOrder({
    root: r.dir,
    base: "development",
    head: "HEAD",
    git: makeGit({ cwd: r.dir }),
  });
  assert.equal(orphan.code, 1);
  assert.match(orphan.lines[0], /no merge-base/);
});

test("gate is wired: migrations:check runs numbers and order; CI passes HEAD^1; box-green runs migrations:check", () => {
  const pkg = JSON.parse(readFileSync(join(here, "../../../../../package.json"), "utf8"));
  // ACA-2999: the root script is the alias ci.yml still calls; the command runs the gate script
  assert.equal(pkg.scripts["migrations:order"], "pnpm academorix check migration-order");
  assert.match(
    readFileSync(join(here, "../../src/core/commands/check/migration-order.command.mjs"), "utf8"),
    /check\/check-migration-order\.mjs/,
  );
  // development's root migrations:check (numbers, then order) is `academorix check migrations` on Window B
  const command = readFileSync(
    join(here, "../../src/core/commands/check/migrations.command.mjs"),
    "utf8",
  );
  assert.match(command, /check-migration-numbers\.script\.mjs[\s\S]*check-migration-order\.mjs/);
  const ci = readFileSync(join(here, "../../../../../.github/workflows/ci.yml"), "utf8");
  assert.match(ci, /MIGRATION_ORDER_BASE: HEAD\^1/);
  assert.match(ci, /pnpm academorix check migrations && pnpm migrations:order/);
  const boxGreen = readFileSync(
    join(here, "../../src/core/scripts/ci/box-green-split.script.mjs"),
    "utf8",
  );
  assert.match(
    boxGreen,
    /id: "migrations:check",\s*tool: "pnpm",\s*args: \["run", "--silent", "academorix", "check", "migrations"\]/,
  );
});

// ---- the sweep ----------------------------------------------------------------------------------------------------

test("sweep reports both clash kinds: duplicates between branches, and below deployed (the ACA-736 shape)", () => {
  const r = makeRepo();
  service(r, "care/safety", "safety", [1, 14]);
  r.commit("deployed");
  r.git("branch", "main");
  // development carries safety 19 (ACA-736) ahead of main; main (deployed) still at 14.
  r.put("services/care/safety/src/database/migrations/19_aca736.up.sql");
  const dev = r.commit("aca-736");
  // Two branches from main both take safety 15, and both are below development's 19.
  r.git("checkout", "-q", "-b", "feat/a", "main");
  r.put("services/care/safety/src/database/migrations/15_a.up.sql");
  const a = r.commit("a");
  r.git("checkout", "-q", "-b", "feat/b", "main");
  r.put("services/care/safety/src/database/migrations/15_b.up.sql");
  const b = r.commit("b");
  const git = makeGit({ cwd: r.dir });
  const deployed = r.git("rev-parse", "main");
  const result = sweep({
    git,
    base: dev,
    deployed,
    revs: [
      { label: "feat/a", sha: a },
      { label: "feat/b", sha: b },
    ],
  });
  assert.deepEqual(
    result.duplicates.map((d) => [d.service, d.number, d.files, d.from]),
    [["care/safety", 15, ["15_a.up.sql", "15_b.up.sql"], ["feat/a", "feat/b"]]],
  );
  // Deployed main is at 14: 15_a / 15_b / 19 are above it, none below deployed yet.
  assert.deepEqual(result.below, []);
  // Once the environment has applied 16 (read by hand), both 15s are below it; 19 is not.
  const revs = [
    { label: "feat/a", sha: a },
    { label: "feat/b", sha: b },
  ];
  const withApplied = sweep({ git, base: dev, deployed, revs, applied: { safety: 16 } });
  assert.deepEqual(
    withApplied.below.map((x) => [x.file, x.from, x.applied]),
    [
      ["15_a.up.sql", "feat/a", 16],
      ["15_b.up.sql", "feat/b", 16],
    ],
  );
  // Once development (with 19) is what runs, both 15s are below the deployed highest.
  const afterDev = sweep({ git, base: dev, deployed: dev, revs });
  assert.deepEqual(
    afterDev.below.map((x) => [x.file, x.deployedHighest, x.applied]),
    [
      ["15_a.up.sql", 19, null],
      ["15_b.up.sql", 19, null],
    ],
  );
  const lines = report(withApplied, { baseLabel: "development", deployedLabel: "main" });
  assert.ok(
    lines.includes(
      "duplicate: care/safety number 15 (up): 15_a.up.sql [feat/a], 15_b.up.sql [feat/b]",
    ),
    lines.join("\n"),
  );
  assert.ok(
    lines.some((l) =>
      l.startsWith(
        "below deployed: care/safety: 15_a.up.sql [feat/a] (number 15) is at or below the applied version 16",
      ),
    ),
  );
  assert.match(lines.at(-1), /1 duplicate\(s\), 2 below deployed/);
});

test("sweep fine: nothing clashes when every branch adds above the deployed highest with distinct numbers", () => {
  const r = makeRepo();
  service(r, "a", "a", [1, 2]);
  const dev = r.commit("dev");
  r.git("branch", "main");
  r.git("checkout", "-q", "-b", "feat/x");
  r.put("services/a/migrations/3_x.up.sql");
  const x = r.commit("x");
  const result = sweep({
    git: makeGit({ cwd: r.dir }),
    base: dev,
    deployed: dev,
    revs: [{ label: "feat/x", sha: x }],
  });
  assert.deepEqual(result.duplicates, []);
  assert.deepEqual(result.below, []);
});
