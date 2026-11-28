// node --test tools/scripts/hooks-fail-closed.test.mjs  (pnpm hooks:test, also in pnpm ci:scripts:test)
//
// The secret scan (pre-commit gitleaks) and the message check (commit-msg commitlint) FAIL CLOSED (CTO ruling
// 28 Nov, ACA-2654): before, a missing tool printed "NOT scanned" / "NOT checked" and exited 0, so a worktree without
// node_modules or a shell without mise's shims committed unscanned. Each job's real `run:` text from lefthook.yml is
// run here with /bin/sh in an empty sandbox (no node_modules) and a PATH of our choosing: no tool at all must refuse
// the commit; a stub tool on PATH (or under mise, or in node_modules) must be run with the hook's arguments and decide.
// gitleaks runs with --ignore-gitleaks-allow (an inline gitleaks:allow never hides a staged line) and with
// GIT_ATTR_SOURCE set to the empty tree (a -diff path in .gitattributes is scanned as text); the real-repository proof
// of both is tools/scripts/hooks-wrapper.test.mjs.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { parse } from "yaml";

const text = readFileSync(new URL("../../lefthook.yml", import.meta.url), "utf8");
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

/** A fresh sandbox: a working folder (no node_modules) and an empty bin folder that is the whole PATH. */
function sandbox() {
  const dir = join(root, String(n++));
  const bin = join(dir, "bin");
  const cwd = join(dir, "work");
  mkdirSync(bin, { recursive: true });
  mkdirSync(cwd, { recursive: true });
  return { dir, bin, cwd, record: join(dir, "argv.txt") };
}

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

/** Run a job script the way lefthook does (sh -c), with PATH = the sandbox bin folder only. */
function runJob(script, box) {
  const result = spawnSync("/bin/sh", ["-c", script], {
    cwd: box.cwd,
    env: { PATH: box.bin, HOME: box.dir, RECORD: box.record },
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

const gitleaksArgs = [
  "protect",
  "--staged",
  "--ignore-gitleaks-allow",
  "--config",
  ".gitleaks.toml",
  "--no-banner",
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

test("gitleaks on PATH scans the staged files and a clean scan passes", () => {
  const box = sandbox();
  stub(join(box.bin, "gitleaks"));
  const { code, out } = runJob(runOf("pre-commit", "gitleaks"), box);
  assert.equal(code, 0, out);
  assert.deepEqual(recorded(box), gitleaksArgs);
});

test("gitleaks runs with the tracked .gitattributes ignored (GIT_ATTR_SOURCE = the empty tree)", () => {
  const box = sandbox();
  writeFileSync(
    join(box.bin, "gitleaks"),
    `#!/bin/sh\nprintf '%s\\n' "attr-source=$GIT_ATTR_SOURCE" "$@" > "$RECORD"\nexit 0\n`,
  );
  chmodSync(join(box.bin, "gitleaks"), 0o755);
  const { code, out } = runJob(runOf("pre-commit", "gitleaks"), box);
  assert.equal(code, 0, out);
  assert.deepEqual(recorded(box), [
    "attr-source=4b825dc642cb6eb9a060e54bf8d69288fbee4904",
    ...gitleaksArgs,
  ]);
});

test("gitleaks on PATH that reports a leak refuses the commit", () => {
  const box = sandbox();
  stub(join(box.bin, "gitleaks"), 1);
  const { code, out } = runJob(runOf("pre-commit", "gitleaks"), box);
  assert.notEqual(code, 0, out);
  assert.match(out, /looks like a secret/);
});

test("gitleaks not on PATH but installed under mise runs through mise exec", () => {
  const box = sandbox();
  miseStub(box.bin, true);
  const { code, out } = runJob(runOf("pre-commit", "gitleaks"), box);
  assert.equal(code, 0, out);
  assert.deepEqual(recorded(box), ["mise-exec", "gitleaks", ...gitleaksArgs]);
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
