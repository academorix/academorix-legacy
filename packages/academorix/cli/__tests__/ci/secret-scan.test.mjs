// node --test packages/academorix/cli/__tests__/ci/secret-scan.test.mjs  (also in pnpm academorix test ci; full-checks.sh secrets runs it with
// SECRET_SCAN_TEST_REQUIRE_GITLEAKS=1, where gitleaks is installed)
//
// packages/academorix/cli/src/core/scripts/ci/secret-scan.sh (ACA-2237): a train is judged by its own history (HEAD's commits on none of the bases)
// and its tree, never by another branch; the every-ref scan stays for the nightly workflow. Each test builds a small
// repository in a temp folder that looks like CI's checkout (refs/remotes/origin/development and origin/main, other
// lanes' branches beside them) and runs the real script with the real .gitleaks.toml.
//
// r4 (CTO hook ruling 28 Nov, ACA-2654): an inline gitleaks:allow and a `git replace` no longer hide a key from the
// train scope (history and tree).
// r5: the train scope takes its bases only as immutable 40-hex shas in SECRETS_BASE (no origin/* default: a ref can be
// moved to the tip); its rules are the first base's .gitleaks.toml and .gitleaksignore, and the train's own
// .gitleaksignore in the tree is not read as fingerprints; a shallow repository or info/grafts is refused (exit 3);
// repository config and attributes (color.ui=always, a textconv, diff.algorithm bogus, smudge filters and
// working-tree-encoding for the tree) change nothing; a gitleaks that logs an ERR line or a wrong count is exit 3.
// r6 (the r5 verifier's probes): each train commit object is scanned as stored, so an `encoding` header (UTF-16LE,
// UTF-16, IBM037), an extra header or the author name hides no key; gitleaks is GITLEAKS (absolute, outside the
// checkout) or the base's mise.toml pin, never the checkout's: a gitleaks inside the checkout is refused (exit 3); and
// a "leaks found" line fails the scan whatever gitleaks' exit code.
//
// No key-shaped literal sits in this file: the "real-looking" value is joined at run time, so the repository's own
// scan has nothing to report here.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const script = join(root, "packages/academorix/cli/src/core/scripts/ci/secret-scan.sh");
const config = join(root, ".gitleaks.toml");

const hasGitleaks = spawnSync("gitleaks", ["version"], { encoding: "utf8" }).status === 0;

/** The real gitleaks binary (not mise's shim, which runs only beside this repository's mise.toml). */
function gitleaksBinary() {
  const viaMise = spawnSync("mise", ["which", "gitleaks"], { cwd: root, encoding: "utf8" });
  if (viaMise.status === 0 && viaMise.stdout.trim()) return viaMise.stdout.trim();
  return realpathSync(
    spawnSync("sh", ["-c", "command -v gitleaks"], { encoding: "utf8" }).stdout.trim(),
  );
}
const required = process.env.SECRET_SCAN_TEST_REQUIRE_GITLEAKS === "1";
// The train scope never takes gitleaks from PATH or the checkout: it is passed by absolute path, as the box step does.
const GITLEAKS = hasGitleaks ? gitleaksBinary() : undefined;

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
if (GITLEAKS) env.GITLEAKS = GITLEAKS;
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
  /** A commit object written as given (plumbing, no hook) on top of HEAD with HEAD's tree; HEAD moves to it. */
  const rawCommit = (headers, message) => {
    const input = Buffer.concat([
      Buffer.from(
        `tree ${git("rev-parse", "HEAD^{tree}")}\nparent ${git("rev-parse", "HEAD")}\n${headers}\n`,
      ),
      Buffer.isBuffer(message) ? message : Buffer.from(message),
    ]);
    const r = spawnSync("git", ["hash-object", "-t", "commit", "-w", "--stdin", "--literally"], {
      cwd: dir,
      env,
      input,
      encoding: "utf8",
    });
    assert.equal(r.status, 0, `git hash-object: ${r.stderr}`);
    git("reset", "-q", "--hard", r.stdout.trim());
    return r.stdout.trim();
  };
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
  return { dir, git, write, commit, remote, rawCommit, scan };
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

  const train = r.scan("train", { SECRETS_BASE: base });
  assert.equal(train.status, 0, train.out);
  assert.match(train.out, new RegExp(`1 commit\\(s\\) of HEAD on none of ${base}`));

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

  const train = r.scan("train", { SECRETS_BASE: base });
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
  const clean = r.scan("train", { SECRETS_BASE: removed });
  assert.equal(clean.status, 0, clean.out);

  // The same key, landed on the base and still in the files: the tree scan reports it.
  r.git("checkout", "-q", "main");
  const kept = r.commit("src/kept.ts", leakLine(), "a key that stays");
  r.remote("development", kept);
  r.git("checkout", "-q", "-b", "train/t3b");
  r.commit("src/clean2.ts", "export const answer = 43;\n");
  const tree = r.scan("train", { SECRETS_BASE: kept });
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
  const fake = r.scan("train", { SECRETS_BASE: base });
  assert.equal(fake.status, 0, fake.out);
  // The same value without the prefix is reported: the prefix is what makes it pass.
  r.commit("src/fixture.test.ts", leakLine(), "not fake any more");
  assert.equal(r.scan("train", { SECRETS_BASE: base }).status, 1);
});

test("HEAD already on the base: no commit to read, the tree is still scanned", (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  const head = r.commit("src/clean.ts", "export const answer = 42;\n");
  r.remote("development", head);
  r.remote("main", head);
  const out = r.scan("train", { SECRETS_BASE: head });
  assert.equal(out.status, 0, out.out);
  assert.match(out.out, /0 commit\(s\) of HEAD/);
  assert.match(out.out, /secret scan, tree: the 2 file\(s\) HEAD tracks/);
});

test("SECRETS_BASE names the bases; a ref, a short sha or a sha that is not a commit is a usage error", (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  const base = r.git("rev-parse", "HEAD");
  r.git("checkout", "-q", "-b", "train/t6");
  r.commit("src/config.ts", leakLine());
  // No origin refs here: the named base alone limits the range.
  const named = r.scan("train", { SECRETS_BASE: base });
  assert.equal(named.status, 1, named.out);
  assert.match(named.out, /1 commit\(s\) of HEAD on none of [0-9a-f]{40}/);
  for (const ref of [
    "origin/no-such-branch",
    "main",
    base.slice(0, 12),
    base.toUpperCase(),
    `${base} main`,
  ]) {
    const bad = r.scan("train", { SECRETS_BASE: ref });
    assert.equal(bad.status, 2, `${ref}: ${bad.out}`);
    assert.match(bad.out, /not a full 40-hex commit sha: refused/, ref);
    assert.doesNotMatch(bad.out, /secret scan, history/, `${ref}: nothing scanned`);
  }
  const missing = r.scan("train", { SECRETS_BASE: "0".repeat(40) });
  assert.equal(missing.status, 2, missing.out);
  assert.match(missing.out, /not a commit here/);
});

test("no SECRETS_BASE is refused (exit 2), even with origin/development in the clone: a ref is never the default", (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  const base = r.git("rev-parse", "HEAD");
  r.git("checkout", "-q", "-b", "train/t7");
  const leak = r.commit("src/config.ts", leakLine());
  // The trap a ref default allows: origin/development moved to the tip empties the range.
  r.remote("development", leak);
  r.remote("main", base);
  for (const extra of [{}, { SECRETS_BASE: "" }]) {
    const out = r.scan("train", extra);
    assert.equal(out.status, 2, out.out);
    assert.match(out.out, /needs SECRETS_BASE=<the bases' 40-hex shas>/);
    assert.doesNotMatch(out.out, /secret scan, history/);
  }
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

test("the rules are the base's: a train fingerprinting its own key in .gitleaksignore still fails, history and tree", (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  writeFileSync(join(r.dir, ".gitleaks.toml"), readFileSync(config, "utf8"));
  r.git("add", ".gitleaks.toml");
  const base = r.commit(".gitleaksignore", "# accepted findings\n", "the base's rules");
  r.git("checkout", "-q", "-b", "train/t10");
  const leak = r.commit("src/config.ts", leakLine(), "add a key");
  // Fingerprints for the history finding and the tree finding, in the train's own .gitleaksignore.
  r.commit(
    ".gitleaksignore",
    `# accepted findings\n${leak}:src/config.ts:generic-api-key:1\nsrc/config.ts:generic-api-key:1\n`,
    "accept my own key",
  );
  // The fingerprints are real: with the train's .gitleaksignore, gitleaks itself lets the key through, history and tree.
  const direct = (args) =>
    spawnSync(gitleaksBinary(), [...args, "--config", config, "--redact", "--no-banner"], {
      cwd: r.dir,
      env,
      encoding: "utf8",
    });
  const viaHistory = direct(["git", `--log-opts=-1 ${leak}`, "."]);
  assert.equal(
    viaHistory.status,
    0,
    `the train's fingerprint hides the history finding: ${viaHistory.stdout}${viaHistory.stderr}`,
  );
  const viaTree = direct(["dir", "."]);
  assert.equal(
    viaTree.status,
    0,
    `the train's fingerprint hides the tree finding: ${viaTree.stdout}${viaTree.stderr}`,
  );
  const train = r.scan("train", { SECRETS_BASE: base, SECRET_SCAN_CONFIG: "" });
  assert.equal(train.status, 1, train.out);
  assert.match(train.out, new RegExp(`rules from ${base}`));
  assert.match(train.out, /src\/config\.ts/);
  // The tree scan alone: from the leaking commit as the base (whose .gitleaksignore has no fingerprint), the one train
  // commit only adds the fingerprints, so the history is clean and the key is found in the tree, where the train's
  // .gitleaksignore is not read as fingerprints.
  const tree = r.scan("train", { SECRETS_BASE: leak, SECRET_SCAN_CONFIG: "" });
  assert.equal(tree.status, 1, tree.out);
  assert.match(tree.out, /1 commit\(s\) of HEAD/);
  assert.match(tree.out, /secret scan, tree:[\s\S]*src\/config\.ts/);
});

test("a shallow repository or info/grafts is refused (exit 3)", (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  const base = r.git("rev-parse", "HEAD");
  r.git("checkout", "-q", "-b", "train/t11");
  r.commit("src/config.ts", leakLine(), "add a key");
  const tip = r.commit("src/clean.ts", "export const answer = 42;\n");
  writeFileSync(join(r.dir, ".git/info/grafts"), `${tip}\n`);
  const grafts = r.scan("train", { SECRETS_BASE: base });
  assert.equal(grafts.status, 3, grafts.out);
  assert.match(grafts.out, /info\/grafts/);
  rmSync(join(r.dir, ".git/info/grafts"));
  writeFileSync(join(r.dir, ".git/shallow"), `${tip}\n`);
  const shallow = r.scan("train", { SECRETS_BASE: base });
  assert.equal(shallow.status, 3, shallow.out);
  assert.match(shallow.out, /shallow/);
  rmSync(join(r.dir, ".git/shallow"));
  assert.equal(r.scan("train", { SECRETS_BASE: base }).status, 1);
});

test("repository config and attributes change nothing: colour, textconv, bogus diff.algorithm, smudge, encodings", (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  const base = r.git("rev-parse", "HEAD");
  r.git("checkout", "-q", "-b", "train/t12");
  r.commit("src/config.ts", leakLine(), "add a key");
  const hide = join(r.dir, ".git/hide.sh");
  writeFileSync(hide, "#!/bin/sh\necho 'export const nothing = 0;'\n");
  chmodSync(hide, 0o755);
  const cases = [
    ["color.ui=always", [["color.ui", "always"]], null],
    ["color.diff=always", [["color.diff", "always"]], null],
    ["diff.algorithm=bogus", [["diff.algorithm", "bogus"]], null],
    ["a textconv through info/attributes", [["diff.hide.textconv", hide]], "* diff=hide\n"],
    [
      "a smudge filter through info/attributes (the tree)",
      [["filter.hide.smudge", hide]],
      "* filter=hide\n",
    ],
    [
      "working-tree-encoding through info/attributes (the tree)",
      [],
      "*.ts working-tree-encoding=UTF-16\n",
    ],
  ];
  for (const [label, pairs, attributes] of cases) {
    for (const [key, value] of pairs) r.git("config", key, value);
    if (attributes) {
      mkdirSync(join(r.dir, ".git/info"), { recursive: true });
      writeFileSync(join(r.dir, ".git/info/attributes"), attributes);
    }
    const out = r.scan("train", { SECRETS_BASE: base });
    for (const [key] of pairs) r.git("config", "--unset", key);
    rmSync(join(r.dir, ".git/info/attributes"), { force: true });
    assert.equal(out.status, 1, `${label}: ${out.out}`);
    assert.match(out.out, /src\/config\.ts/, label);
    // Both scans report it: the history (a commit) and the tree (the file HEAD tracks).
    assert.ok(
      out.out.split("src/config.ts").length - 1 >= 2,
      `${label}: history and tree: ${out.out}`,
    );
  }
  // The train's own .gitattributes cannot re-encode or filter the tree either (GIT_ATTR_SOURCE = the empty tree).
  r.commit(".gitattributes", "*.ts working-tree-encoding=UTF-16 -diff\n", "attributes");
  const own = r.scan("train", { SECRETS_BASE: base });
  assert.equal(own.status, 1, own.out);
  assert.ok(own.out.split("src/config.ts").length - 1 >= 2, own.out);
});

test("a gitleaks that logs an ERR line or a wrong commit count is a scan that cannot be trusted (exit 3)", (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  const base = r.git("rev-parse", "HEAD");
  r.git("checkout", "-q", "-b", "train/t13");
  r.commit("src/clean.ts", "export const answer = 42;\n");
  assert.equal(r.scan("train", { SECRETS_BASE: base }).status, 0);
  const real = gitleaksBinary();
  const wrappers = mkdtempSync(join(tmpdir(), "secret-scan-gitleaks-"));
  t.after(() => rmSync(wrappers, { recursive: true, force: true }));
  for (const [label, sedScript, message] of [
    [
      "an ERR line",
      "$a\\\n1:00PM ERR [git] hint: something went wrong",
      /gitleaks logged an error on the history/,
    ],
    [
      "a wrong count",
      "s/ 1 commits scanned/ 0 commits scanned/",
      /gitleaks scanned 0 commit\(s\) of the history, git log -p has 1/,
    ],
  ]) {
    // Outside the checkout: a gitleaks inside it (or its git folder) is refused before it runs.
    const wrapper = join(wrappers, `gitleaks-${label.replaceAll(" ", "-")}`);
    writeFileSync(
      wrapper,
      `#!/bin/sh\nout="$("${real}" "$@" 2>&1)"; rc=$?\nif [ "$1" = git ]; then printf '%s\\n' "$out" | sed '${sedScript}'; else printf '%s\\n' "$out"; fi\nexit $rc\n`,
    );
    chmodSync(wrapper, 0o755);
    const out = r.scan("train", { SECRETS_BASE: base, GITLEAKS: wrapper });
    assert.equal(out.status, 3, `${label}: ${out.out}`);
    assert.match(out.out, message, label);
  }
});

test("an unknown scope is a usage error", (t) => {
  const r = fixtureRepo(t);
  const out = r.scan("everything");
  assert.equal(out.status, 2, out.out);
  assert.match(
    out.out,
    /usage: packages\/academorix\/cli\/src\/core\/scripts\/ci\/secret-scan\.sh \[train\|all\]/,
  );
});

test("each train commit object is scanned as stored: encoding headers, an extra header, the author name", (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  const base = r.git("rev-parse", "HEAD");
  r.git("checkout", "-q", "-b", "train/r6");
  const who = "v <v@example.invalid> 1700000000 +0000";
  const people = `author ${who}\ncommitter ${who}\n`;
  const shas = {};
  for (const encoding of ["UTF-16LE", "UTF-16", "IBM037"]) {
    shas[`encoding ${encoding}`] = r.rawCommit(
      `${people}encoding ${encoding}\n`,
      `feat: note\n\n${leakLine()}`,
    );
  }
  shas["an extra header"] = r.rawCommit(`${people}x-config ${leakLine().trim()}\n`, "feat: note\n");
  // A GitHub token shape (rule github-pat), made at run time: the generic rule reads "author apiKey = ..." as no
  // assignment (its keyword list holds "auth"), which is gitleaks' rule, not this scan.
  const pat = `${["gh", "p_"].join("")}${randomBytes(27).toString("base64url").replace(/[-_]/g, "x")}`;
  shas["the author name"] = r.rawCommit(
    `author deploy_token = "${pat}" <v@example.invalid> 1700000000 +0000\ncommitter ${who}\n`,
    "feat: note\n",
  );
  shas["UTF-16LE bytes behind an IBM037 header"] = r.rawCommit(
    `${people}encoding IBM037\n`,
    Buffer.from(`feat: note\n\n${leakLine()}`, "utf16le"),
  );
  const out = r.scan("train", { SECRETS_BASE: base });
  assert.equal(out.status, 1, out.out);
  assert.match(out.out, /secret scan, commit objects: 6 commit\(s\)/);
  for (const [label, sha] of Object.entries(shas)) {
    const rule = label === "the author name" ? "github-pat" : "generic-api-key";
    assert.match(out.out, new RegExp(`FINDING  ${sha}  rules: ${rule}`), label);
  }
  assert.ok(!out.out.includes(REAL_LOOKING), "the value never appears");
  assert.ok(!out.out.includes(pat), "the token never appears");
  // A clean commit object passes.
  const clean = fixtureRepo(t);
  const cleanBase = clean.git("rev-parse", "HEAD");
  clean.rawCommit(`${people}encoding UTF-16LE\n`, "feat: note\n");
  assert.equal(clean.scan("train", { SECRETS_BASE: cleanBase }).status, 0);
});

test("gitleaks never comes from the checkout: inside it, in its git folder or relative is refused (exit 3)", (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  const base = r.git("rev-parse", "HEAD");
  r.git("checkout", "-q", "-b", "train/r6b");
  r.commit("src/clean.ts", "export const answer = 42;\n");
  const inTree = join(r.dir, "tools/gitleaks");
  mkdirSync(dirname(inTree), { recursive: true });
  writeFileSync(inTree, `#!/bin/sh\nexec "${GITLEAKS}" "$@"\n`);
  chmodSync(inTree, 0o755);
  const inGitDir = join(r.dir, ".git/gitleaks");
  writeFileSync(inGitDir, `#!/bin/sh\nexec "${GITLEAKS}" "$@"\n`);
  chmodSync(inGitDir, 0o755);
  for (const value of [inTree, inGitDir]) {
    const out = r.scan("train", { SECRETS_BASE: base, GITLEAKS: value });
    assert.equal(out.status, 3, `${value}: ${out.out}`);
    assert.match(out.out, /gitleaks at \S+ is inside the checkout or its git folder/);
  }
  const relative = r.scan("train", { SECRETS_BASE: base, GITLEAKS: "tools/gitleaks" });
  assert.equal(relative.status, 3, relative.out);
  assert.match(relative.out, /GITLEAKS must be an absolute path/);
  // GITLEAKS unset and no mise.toml in the base: nothing pins gitleaks; gitleaks on PATH is never taken.
  const unset = r.scan("train", { SECRETS_BASE: base, GITLEAKS: "" });
  assert.equal(unset.status, 3, unset.out);
  assert.match(unset.out, /GITLEAKS is unset and the base \S+ has no mise\.toml/);
});

test('a "leaks found" line fails the scan whatever gitleaks\' exit code', (t) => {
  if (!needGitleaks(t)) return;
  const r = fixtureRepo(t);
  const base = r.git("rev-parse", "HEAD");
  r.git("checkout", "-q", "-b", "train/r6c");
  r.commit("src/config.ts", leakLine(), "add a key");
  const dir = mkdtempSync(join(tmpdir(), "secret-scan-exit0-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const exit0 = join(dir, "gitleaks");
  // Runs the real gitleaks (its findings and its "leaks found" line), then exits 0 for git and dir.
  writeFileSync(
    exit0,
    `#!/bin/sh\n"${GITLEAKS}" "$@"; rc=$?\ncase "$1" in git|dir) exit 0 ;; esac\nexit $rc\n`,
  );
  chmodSync(exit0, 0o755);
  const out = r.scan("train", { SECRETS_BASE: base, GITLEAKS: exit0 });
  assert.equal(out.status, 1, out.out);
  assert.match(out.out, /leaks found: [1-9]/);
});
