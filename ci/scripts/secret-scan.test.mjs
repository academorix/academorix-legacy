// node --test ci/scripts/secret-scan.test.mjs  (also in pnpm ci:scripts:test; full-checks.sh secrets runs it with
// SECRET_SCAN_TEST_REQUIRE_GITLEAKS=1, where gitleaks is installed)
//
// ci/scripts/secret-scan.sh (ACA-2237): a train is judged by its own history (HEAD's commits on none of the bases)
// and its tree, never by another branch; the every-ref scan stays for the nightly workflow. Each test builds a small
// repository in a temp folder that looks like CI's checkout (refs/remotes/origin/development and origin/main, other
// lanes' branches beside them) and runs the real script with the real .gitleaks.toml.
//
// r4 (CTO hook ruling 28 Nov, ACA-2654): an inline gitleaks:allow and a `git replace` no longer hide a key from the
// train scope (history and tree).
//
// No key-shaped literal sits in this file: the "real-looking" value is joined at run time, so the repository's own
// scan has nothing to report here.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const script = join(root, "ci/scripts/secret-scan.sh");
const config = join(root, ".gitleaks.toml");

const hasGitleaks = spawnSync("gitleaks", ["version"], { encoding: "utf8" }).status === 0;
const required = process.env.SECRET_SCAN_TEST_REQUIRE_GITLEAKS === "1";

/** Skip when gitleaks is not installed, unless the caller requires it (full-checks.sh secrets does). */
function needGitleaks(t) {
  if (hasGitleaks) return true;
  assert.ok(!required, "SECRET_SCAN_TEST_REQUIRE_GITLEAKS=1 but gitleaks is not on PATH");
  t.skip("gitleaks not installed here: full-checks secrets runs this test with it");
  return false;
}

// A value the generic-api-key rule reports (the same shape as the allowlist test's "new key"), joined at run time.
const REAL_LOOKING = ["Zq8Lm2Xv9T", "nR4wKcYb1H", "d5Gf3Jp6Sa", "0xQe7Vu"].join("");
const leakLine = (value = REAL_LOOKING) => `export const apiKey = "${value}";\n`;

const env = {
  ...process.env,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.test",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.test",
  SECRET_SCAN_CONFIG: config,
};
delete env.SECRETS_BASE;
delete env.GIT_DIR;
delete env.GIT_INDEX_FILE;
delete env.GIT_WORK_TREE;

/** A repository in a temp folder with a first commit on main; returns small helpers over it. */
function fixtureRepo(t) {
  const dir = mkdtempSync(join(tmpdir(), "secret-scan-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => {
    const r = spawnSync("git", args, { cwd: dir, env, encoding: "utf8" });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const commit = (path, text, message = `change ${path}`) => {
    if (text === null) git("rm", "-q", path);
    else {
      write(path, text);
      git("add", path);
    }
    git("commit", "-q", "-m", message);
    return git("rev-parse", "HEAD");
  };
  /** Point refs/remotes/origin/<name> at a commit, as CI's checkout (fetch-depth 0) leaves every branch. */
  const remote = (name, sha) => git("update-ref", `refs/remotes/origin/${name}`, sha);
  const scan = (mode = "train", extra = {}) => {
    const r = spawnSync("bash", [script, mode], {
      cwd: dir,
      env: { ...env, ...extra },
      encoding: "utf8",
    });
    return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
  };
  git("init", "-q", "-b", "main");
  commit("README.md", "# fixture repository\n", "first");
  return { dir, git, write, commit, remote, scan };
}

test("a finding on another branch, outside the train's range, does not fail the train; every-ref still reports it", (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  const base = r.git("rev-parse", "HEAD");
  r.remote("development", base);
  r.remote("main", base);
  // Another lane's branch carries a real-looking key (the 24 Nov case: a commit on no train).
  r.git("checkout", "-q", "-b", "lane/other");
  r.remote("lane/other", r.commit("src/other.ts", leakLine()));
  // The train: base + a clean change.
  r.git("checkout", "-q", "-b", "train/t1", base);
  r.commit("src/clean.ts", "export const answer = 42;\n");

  const train = r.scan("train");
  assert.equal(train.status, 0, train.out);
  assert.match(train.out, /1 commit\(s\) of HEAD on none of origin\/development origin\/main/);

  const all = r.scan("all");
  assert.equal(all.status, 1, all.out);
  assert.match(all.out, /src\/other\.ts/);
});

test("a real-looking key inside the train's range fails it, even when a later commit of the train removes it", (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  const base = r.git("rev-parse", "HEAD");
  r.remote("development", base);
  r.remote("main", base);
  r.git("checkout", "-q", "-b", "train/t2");
  r.commit("src/config.ts", leakLine(), "add a key");
  r.commit("src/config.ts", "export const apiKey = process.env.API_KEY;\n", "read it from the env");

  const train = r.scan("train");
  assert.equal(train.status, 1, train.out);
  assert.match(train.out, /2 commit\(s\) of HEAD/);
  assert.match(train.out, /src\/config\.ts/);
  assert.doesNotMatch(train.out, new RegExp(REAL_LOOKING), "the value is redacted");
});

test("a key the base's history removed is out of range; a key still in the tree fails the train", (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  r.commit("src/old.ts", leakLine(), "an old key");
  const removed = r.commit("src/old.ts", null, "the old key removed");
  r.remote("development", removed);
  r.remote("main", removed);
  r.git("checkout", "-q", "-b", "train/t3");
  r.commit("src/clean.ts", "export const answer = 42;\n");
  const clean = r.scan("train");
  assert.equal(clean.status, 0, clean.out);

  // The same key, landed on the base and still in the files: the tree scan reports it.
  r.git("checkout", "-q", "main");
  const kept = r.commit("src/kept.ts", leakLine(), "a key that stays");
  r.remote("development", kept);
  r.git("checkout", "-q", "-b", "train/t3b");
  r.commit("src/clean2.ts", "export const answer = 43;\n");
  const tree = r.scan("train");
  assert.equal(tree.status, 1, tree.out);
  assert.match(tree.out, /src\/kept\.ts/);
});

test("a fixture with an obviously fake value (fake- prefix) passes inside the range", (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  const base = r.git("rev-parse", "HEAD");
  r.remote("development", base);
  r.git("checkout", "-q", "-b", "train/t4");
  r.commit("src/fixture.test.ts", leakLine(`fake-${REAL_LOOKING}`), "a fake fixture");
  const fake = r.scan("train");
  assert.equal(fake.status, 0, fake.out);
  // The same value without the prefix is reported: the prefix is what makes it pass.
  r.commit("src/fixture.test.ts", leakLine(), "not fake any more");
  assert.equal(r.scan("train").status, 1);
});

test("HEAD already on the base: no commit to read, the tree is still scanned", (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  const head = r.commit("src/clean.ts", "export const answer = 42;\n");
  r.remote("development", head);
  r.remote("main", head);
  const out = r.scan("train");
  assert.equal(out.status, 0, out.out);
  assert.match(out.out, /0 commit\(s\) of HEAD/);
  assert.match(out.out, /secret scan, tree: the 2 file\(s\) HEAD tracks/);
});

test("SECRETS_BASE names the bases; a base that is not a commit is a usage error", (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  const base = r.git("rev-parse", "HEAD");
  r.git("checkout", "-q", "-b", "train/t6");
  r.commit("src/config.ts", leakLine());
  // No origin refs here: the named base alone limits the range.
  const named = r.scan("train", { SECRETS_BASE: base });
  assert.equal(named.status, 1, named.out);
  assert.match(named.out, /1 commit\(s\) of HEAD on none of [0-9a-f]{40}/);
  const bad = r.scan("train", { SECRETS_BASE: "origin/no-such-branch" });
  assert.equal(bad.status, 2, bad.out);
  assert.match(bad.out, /not a commit here/);
});

test("no base branch in the clone: all of HEAD's history, still no other branch", (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  const base = r.git("rev-parse", "HEAD");
  r.git("checkout", "-q", "-b", "lane/other");
  r.commit("src/other.ts", leakLine());
  r.git("checkout", "-q", "-b", "train/t7", base);
  r.commit("src/clean.ts", "export const answer = 42;\n");
  const out = r.scan("train");
  assert.equal(out.status, 0, out.out);
  assert.match(out.out, /no base branch in this clone/);
  assert.match(out.out, /all 2 commit\(s\) of HEAD/);
});

test("an inline gitleaks:allow hides nothing: the train fails in its history and its tree", (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  const base = r.git("rev-parse", "HEAD");
  r.git("checkout", "-q", "-b", "train/t8");
  r.commit("src/config.ts", leakLine().replace(";\n", "; // gitleaks:allow\n"), "add a key");
  const train = r.scan("train", { SECRETS_BASE: base });
  assert.equal(train.status, 1, train.out);
  assert.match(train.out, /src\/config\.ts/);
  assert.doesNotMatch(train.out, new RegExp(REAL_LOOKING), "the value is redacted");
});

test("git replace hides nothing: the commit really at HEAD is scanned, history and tree", (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  const base = r.git("rev-parse", "HEAD");
  r.git("checkout", "-q", "-b", "clean");
  const good = r.commit("src/config.ts", "export const apiKey = process.env.API_KEY;\n");
  r.git("checkout", "-q", "-b", "train/t9", base);
  const bad = r.commit("src/config.ts", leakLine(), "add a key");
  r.git("replace", bad, good);
  assert.match(r.git("show", "HEAD:src/config.ts"), /process\.env/, "git shows the replacement");
  const train = r.scan("train", { SECRETS_BASE: base });
  assert.equal(train.status, 1, train.out);
  assert.match(train.out, /src\/config\.ts/);
});

test("an unknown scope is a usage error", (t) => {
  const r = fixtureRepo(t);
  const out = r.scan("everything");
  assert.equal(out.status, 2, out.out);
  assert.match(out.out, /usage: ci\/scripts\/secret-scan\.sh \[train\|all\]/);
});
