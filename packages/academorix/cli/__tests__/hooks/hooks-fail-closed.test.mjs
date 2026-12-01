// node --test packages/academorix/cli/__tests__/hooks/hooks-fail-closed.test.mjs  (pnpm academorix test hooks, also in pnpm academorix test ci)
//
// The secret scan (pre-commit gitleaks) and the message check (commit-msg commitlint) FAIL CLOSED (CTO ruling
// 28 Nov, ACA-2654): before, a missing tool printed "NOT scanned" / "NOT checked" and exited 0, so a worktree without
// node_modules or a shell without mise's shims committed unscanned. Each job's real `run:` text from lefthook.yml is
// run here with /bin/sh in an empty sandbox (no node_modules) and a PATH of our choosing: no tool at all must refuse
// the commit; a stub tool on PATH (or under mise, or in node_modules) must be run with the hook's arguments and decide.
// gitleaks runs with --ignore-gitleaks-allow (an inline gitleaks:allow never hides a staged line) and with
// GIT_ATTR_SOURCE set to the empty tree (a -diff path in .gitattributes is scanned as text); the real-repository proof
// of both is packages/academorix/cli/__tests__/gen/hooks-wrapper.test.mjs.
// r5 (CTO hook ruling 28 Nov, ACA-2654): the gitleaks job runs in a git repository here (it reads HEAD's
// .gitleaks.toml and .gitleaksignore, never the worktree's), from --source <an empty folder> with GIT_WORK_TREE there
// and the commit's index, with GIT_CONFIG_COUNT overrides (color.ui / color.diff never, core.bigFileThreshold 2g,
// core.attributesFile /dev/null, diff.noprefix false), GIT_EXTERNAL_DIFF and GIT_CONFIG_PARAMETERS unset; an ERR line
// from gitleaks refuses the commit even when gitleaks exits 0.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { parse } from "yaml";

const text = readFileSync(new URL("../../../../../lefthook.yml", import.meta.url), "utf8");
const config = parse(text);

/** The `run:` script of the job called `name` in `<hook>.jobs`. */
function runOf(hook, name) {
  const job = (config[hook]?.jobs ?? []).find((j) => j.name === name);
  assert.ok(job, `lefthook.yml has a ${hook}.jobs entry named ${name}`);
  assert.equal(typeof job.run, "string", `lefthook.yml ${hook} job ${name} has a run script`);
  return job.run;
}

const root = mkdtempSync(join(tmpdir(), "hooks-fail-closed-"));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;

const BASE_PATH = "/usr/bin:/bin";
for (const tool of ["gitleaks", "mise", "commitlint"]) {
  const found = spawnSync("sh", ["-c", `command -v ${tool}`], {
    env: { PATH: BASE_PATH },
    encoding: "utf8",
  });
  assert.notEqual(found.status, 0, `${BASE_PATH} must not hold ${tool}: ${found.stdout}`);
}

/**
 * A fresh sandbox: a working folder (no node_modules) that is a git repository whose HEAD holds `.gitleaks.toml`
 * (HEAD_CONFIG) and `.gitleaksignore` (HEAD_IGNORE), and an empty bin folder in front of /usr/bin:/bin (which hold
 * none of the tools, asserted above).
 */
function sandbox() {
  const dir = join(root, String(n++));
  const bin = join(dir, "bin");
  const cwd = join(dir, "work");
  mkdirSync(bin, { recursive: true });
  mkdirSync(cwd, { recursive: true });
  const git = (...args) => {
    const r = spawnSync("git", args, {
      cwd,
      env: {
        PATH: BASE_PATH,
        HOME: dir,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_AUTHOR_NAME: "test",
        GIT_AUTHOR_EMAIL: "test@example.test",
        GIT_COMMITTER_NAME: "test",
        GIT_COMMITTER_EMAIL: "test@example.test",
      },
      encoding: "utf8",
    });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  git("init", "-q", "-b", "main");
  writeFileSync(join(cwd, ".gitleaks.toml"), HEAD_CONFIG);
  writeFileSync(join(cwd, ".gitleaksignore"), HEAD_IGNORE);
  git("add", ".gitleaks.toml", ".gitleaksignore");
  git("commit", "-q", "-m", "chore: rules");
  return { dir, bin, cwd, git, record: join(dir, "argv.txt") };
}

const HEAD_CONFIG = 'title = "the rules in HEAD"\n';
const HEAD_IGNORE = "# the fingerprints in HEAD\n";

/** An executable /bin/sh stub at `path` that writes its argv (one per line) to $RECORD and exits `code`. */
function stub(path, code = 0, label = "") {
  const tag = label ? `"${label}" ` : "";
  writeFileSync(path, `#!/bin/sh\nprintf '%s\\n' ${tag}"$@" > "$RECORD"\nexit ${code}\n`);
  chmodSync(path, 0o755);
}

/** A mise stub: `mise which gitleaks` succeeds only when `installed`; `mise exec -- <cmd> ...` records argv. */
function miseStub(bin, installed) {
  writeFileSync(
    join(bin, "mise"),
    [
      "#!/bin/sh",
      'case "$1" in',
      `  which) ${installed ? 'echo "/mise/installs/gitleaks/bin/gitleaks"; exit 0' : "exit 1"} ;;`,
      '  exec) shift; [ "$1" = "--" ] && shift; printf \'%s\\n\' mise-exec "$@" > "$RECORD"; exit 0 ;;',
      "esac",
      "exit 2",
      "",
    ].join("\n"),
  );
  chmodSync(join(bin, "mise"), 0o755);
}

/** Run a job script the way lefthook does (sh -c), with PATH = the sandbox bin folder, then /usr/bin:/bin. */
function runJob(script, box, extra = {}) {
  const result = spawnSync("/bin/sh", ["-c", script], {
    cwd: box.cwd,
    env: {
      PATH: `${box.bin}:${BASE_PATH}`,
      HOME: box.dir,
      RECORD: box.record,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      ...extra,
    },
    encoding: "utf8",
  });
  assert.equal(result.error, undefined, String(result.error));
  return { code: result.status, out: `${result.stdout}${result.stderr}` };
}

const recorded = (box) => readFileSync(box.record, "utf8").trim().split("\n");

/** commit-msg passes the message file as {1}; lefthook substitutes it before the shell runs. */
function commitlintScript(box) {
  const msg = join(box.cwd, "COMMIT_EDITMSG");
  writeFileSync(msg, "fix: a message\n");
  return { script: runOf("commit-msg", "commitlint").replaceAll("{1}", msg), msg };
}

/**
 * A gitleaks stub: records its argv ($RECORD), its working folder and GIT_* environment ($RECORD.env), and copies the
 * files given to --config and --gitleaks-ignore-path ($RECORD.config, $RECORD.ignore); prints `say` and exits `code`.
 */
function gitleaksStub(path, { code = 0, say = "" } = {}) {
  writeFileSync(
    path,
    [
      "#!/bin/sh",
      `printf '%s\\n' "$@" > "$RECORD"`,
      `{ echo "PWD=$(pwd)"; env | grep '^GIT_' | sort; } > "$RECORD.env"`,
      'while [ "$#" -gt 0 ]; do',
      '  case "$1" in',
      '    --config) cp "$2" "$RECORD.config" ;;',
      '    --gitleaks-ignore-path) cp "$2" "$RECORD.ignore" ;;',
      "  esac",
      "  shift",
      "done",
      say ? `echo "${say}"` : ":",
      `exit ${code}`,
      "",
    ].join("\n"),
  );
  chmodSync(path, 0o755);
}

/** The argv the gitleaks job passes, with the run's temp folder replaced by <scan>. */
function gitleaksArgv(box) {
  const argv = recorded(box);
  const source = argv[argv.indexOf("--source") + 1];
  const scan = dirname(source);
  return { argv: argv.map((arg) => arg.replace(scan, "<scan>")), scan };
}

const gitleaksArgs = [
  "protect",
  "--staged",
  "--source",
  "<scan>/source",
  "--ignore-gitleaks-allow",
  "--config",
  "<scan>/gitleaks.toml",
  "--gitleaks-ignore-path",
  "<scan>/gitleaksignore",
  "--no-banner",
  "--no-color",
  "--redact",
];

test("gitleaks: no gitleaks and no mise refuses the commit", () => {
  const box = sandbox();
  const { code, out } = runJob(runOf("pre-commit", "gitleaks"), box);
  assert.notEqual(code, 0, out);
  assert.match(out, /gitleaks not found/);
  assert.match(out, /mise install/);
});

test("gitleaks: mise without an installed gitleaks refuses the commit", () => {
  const box = sandbox();
  miseStub(box.bin, false);
  const { code, out } = runJob(runOf("pre-commit", "gitleaks"), box);
  assert.notEqual(code, 0, out);
  assert.match(out, /gitleaks not found/);
});

test("gitleaks on PATH scans the staged files with HEAD's rules from an empty source folder; a clean scan passes", () => {
  const box = sandbox();
  gitleaksStub(join(box.bin, "gitleaks"));
  // The worktree's rule files differ from HEAD's: an edit that flags nothing and a fingerprint file of its own.
  writeFileSync(join(box.cwd, ".gitleaks.toml"), 'title = "flags nothing"\n');
  writeFileSync(join(box.cwd, ".gitleaksignore"), "notes.txt:github-pat:1\n");
  const { code, out } = runJob(runOf("pre-commit", "gitleaks"), box, {
    GIT_EXTERNAL_DIFF: "/bin/true",
    GIT_CONFIG_PARAMETERS: "'color.ui'='always'",
  });
  assert.equal(code, 0, out);
  const { argv, scan } = gitleaksArgv(box);
  assert.deepEqual(argv, gitleaksArgs);
  assert.equal(readFileSync(`${box.record}.config`, "utf8"), HEAD_CONFIG, "HEAD's .gitleaks.toml");
  assert.equal(readFileSync(`${box.record}.ignore`, "utf8"), HEAD_IGNORE, "HEAD's .gitleaksignore");
  const environment = readFileSync(`${box.record}.env`, "utf8").trim().split("\n");
  const gitdir = realpathSync(join(box.cwd, ".git"));
  for (const line of [
    `PWD=${realpathSync(box.cwd)}`,
    "GIT_ATTR_SOURCE=4b825dc642cb6eb9a060e54bf8d69288fbee4904",
    "GIT_CONFIG_COUNT=5",
    "GIT_CONFIG_KEY_0=color.ui",
    "GIT_CONFIG_VALUE_0=never",
    "GIT_CONFIG_KEY_1=color.diff",
    "GIT_CONFIG_VALUE_1=never",
    "GIT_CONFIG_KEY_2=core.bigFileThreshold",
    "GIT_CONFIG_VALUE_2=2g",
    "GIT_CONFIG_KEY_3=core.attributesFile",
    "GIT_CONFIG_VALUE_3=/dev/null",
    "GIT_CONFIG_KEY_4=diff.noprefix",
    "GIT_CONFIG_VALUE_4=false",
    `GIT_DIR=${gitdir}`,
    `GIT_INDEX_FILE=${gitdir}/index`,
    `GIT_WORK_TREE=${scan}/source`,
    "GIT_NO_REPLACE_OBJECTS=1",
  ]) {
    assert.ok(environment.includes(line), `${line} in ${environment.join(" ")}`);
  }
  assert.ok(
    !environment.some((line) => line.startsWith("GIT_EXTERNAL_DIFF=")),
    "GIT_EXTERNAL_DIFF unset",
  );
  assert.ok(
    !environment.some((line) => line.startsWith("GIT_CONFIG_PARAMETERS=")),
    "GIT_CONFIG_PARAMETERS unset",
  );
  assert.equal(existsSync(scan), false, "the temp folder is removed");
});

test("gitleaks on PATH that reports a leak refuses the commit", () => {
  const box = sandbox();
  gitleaksStub(join(box.bin, "gitleaks"), { code: 1 });
  const { code, out } = runJob(runOf("pre-commit", "gitleaks"), box);
  assert.notEqual(code, 0, out);
  assert.match(out, /looks like a secret/);
});

test("gitleaks that logs an ERR line refuses the commit even when it exits 0 (a git hint it scanned past)", () => {
  const box = sandbox();
  gitleaksStub(join(box.bin, "gitleaks"), {
    say: "7:12PM ERR [git] hint: Support for <GIT_DIR>/info/grafts is deprecated",
  });
  const { code, out } = runJob(runOf("pre-commit", "gitleaks"), box);
  assert.notEqual(code, 0, out);
  assert.match(out, /gitleaks reported an error/);
});

test("gitleaks: a HEAD without .gitleaks.toml refuses the commit", () => {
  const box = sandbox();
  gitleaksStub(join(box.bin, "gitleaks"));
  box.git("rm", "-q", ".gitleaks.toml");
  box.git("commit", "-q", "-m", "chore: no rules");
  writeFileSync(join(box.cwd, ".gitleaks.toml"), HEAD_CONFIG);
  const { code, out } = runJob(runOf("pre-commit", "gitleaks"), box);
  assert.notEqual(code, 0, out);
  assert.match(out, /HEAD has no \.gitleaks\.toml/);
});

test("gitleaks not on PATH but installed under mise runs through mise exec", () => {
  const box = sandbox();
  miseStub(box.bin, true);
  const { code, out } = runJob(runOf("pre-commit", "gitleaks"), box);
  assert.equal(code, 0, out);
  const argv = recorded(box);
  assert.deepEqual(argv.slice(0, 2), ["mise-exec", "gitleaks"]);
  const scan = dirname(argv[argv.indexOf("--source") + 1]);
  assert.deepEqual(
    argv.slice(2).map((arg) => arg.replace(scan, "<scan>")),
    gitleaksArgs,
  );
});

test("commitlint: no node_modules and none on PATH refuses the commit", () => {
  const box = sandbox();
  const { script } = commitlintScript(box);
  const { code, out } = runJob(script, box);
  assert.notEqual(code, 0, out);
  assert.match(out, /commitlint not found/);
  assert.match(out, /pnpm install --frozen-lockfile --offline/);
});

test("commitlint from the workspace install checks the message file", () => {
  const box = sandbox();
  mkdirSync(join(box.cwd, "node_modules", ".bin"), { recursive: true });
  stub(join(box.cwd, "node_modules", ".bin", "commitlint"), 0, "workspace");
  const { script, msg } = commitlintScript(box);
  const { code, out } = runJob(script, box);
  assert.equal(code, 0, out);
  assert.deepEqual(recorded(box), ["workspace", "--edit", msg]);
});

test("commitlint on PATH checks the message file, and a bad message refuses the commit", () => {
  const box = sandbox();
  stub(join(box.bin, "commitlint"));
  const { script, msg } = commitlintScript(box);
  const ok = runJob(script, box);
  assert.equal(ok.code, 0, ok.out);
  assert.deepEqual(recorded(box), ["--edit", msg]);
  stub(join(box.bin, "commitlint"), 1);
  assert.notEqual(runJob(script, box).code, 0);
});

test("neither job keeps a skip path: no 'NOT scanned' / 'NOT checked' / 'skipped' and no exit 0", () => {
  for (const [hook, name] of [
    ["pre-commit", "gitleaks"],
    ["commit-msg", "commitlint"],
  ]) {
    const run = runOf(hook, name);
    assert.doesNotMatch(run, /NOT scanned|NOT checked|skipped|not installed/i, `${hook} ${name}`);
    assert.doesNotMatch(run, /\bexit\s+0\b/, `${hook} ${name}`);
    assert.doesNotMatch(run, /\|\|\s*true\b/, `${hook} ${name}`);
    assert.match(run, /\bexit 1\b/, `${hook} ${name} refuses when the tool is missing`);
  }
});

test("the header says both fail closed and keeps the owner-only bypass contract", () => {
  assert.match(text, /gitleaks and commitlint FAIL CLOSED/);
  assert.match(text, /Bypass once with LEFTHOOK=0 only on the owner's word\./);
});
