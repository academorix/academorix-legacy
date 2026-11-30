#!/usr/bin/env node
/* Tests for wait-for-check.sh (ACA-1990): the deploy's wait for ci.yml "verify" runs with a PATH that
   holds only a fake curl, jq and sleep, so it can never reach the GitHub CLI. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../src/core/scripts/ci/wait-for-check.sh",
);
const which = (tool) =>
  spawnSync("bash", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim();
const bash = which("bash");
const tools = { jq: which("jq"), sleep: which("sleep") };
const SHA = "0123456789abcdef0123456789abcdef01234567";
const runs = (...states) =>
  JSON.stringify({ check_runs: states.map(([status, conclusion]) => ({ status, conclusion })) });

/* answers[i] is the body of call i+1 (null = the API fails, exit 22); the last answer repeats. */
const run = (answers, { sha = SHA, env = {} } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), "wait-check-"));
  const bin = join(dir, "bin");
  spawnSync("mkdir", [bin]);
  for (const [name, path] of Object.entries(tools)) symlinkSync(path, join(bin, name));
  writeFileSync(join(dir, "count"), "0");
  answers.forEach((a, i) => a !== null && writeFileSync(join(dir, `${i + 1}.json`), a));
  const fake = [
    `#!${bash}`,
    'n=$(( $(<"$FAKE_DIR/count") + 1 )); echo "$n" > "$FAKE_DIR/count"',
    `[ "$n" -le ${answers.length} ] || n=${answers.length}`,
    'printf "%s\\n" "$@" > "$FAKE_DIR/args"',
    '[ -f "$FAKE_DIR/$n.json" ] || exit 22',
    'printf "%s" "$(<"$FAKE_DIR/$n.json")"',
  ].join("\n");
  writeFileSync(join(bin, "curl"), fake, { mode: 0o755 });
  const r = spawnSync(bash, [script, sha, "verify"], {
    encoding: "utf8",
    env: {
      PATH: bin,
      FAKE_DIR: dir,
      GITHUB_REPOSITORY: "o/r",
      GITHUB_TOKEN: "t",
      WAIT_SECONDS: "0",
      WAIT_TRIES: "5",
      ...env,
    },
  });
  const read = (f) => {
    try {
      return readFileSync(join(dir, f), "utf8");
    } catch {
      return "";
    }
  };
  return {
    code: r.status,
    out: r.stdout + r.stderr,
    calls: Number(read("count")),
    args: read("args"),
  };
};

const skip = !tools.jq || !tools.sleep ? "jq or sleep is not installed here" : false;

test("passes on a green verify, with no gh on PATH", { skip }, () => {
  const r = run([runs(["completed", "success"])]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /verify passed/);
  assert.equal(r.calls, 1);
  assert.match(r.args, new RegExp(`/repos/o/r/commits/${SHA}/check-runs\\?check_name=verify`));
  assert.match(r.args, /Authorization: Bearer t/);
  assert.equal(
    spawnSync(bash, ["-c", "command -v gh"], { env: { PATH: "/nonexistent" } }).status,
    1,
  );
});

test("keeps waiting while verify is missing, queued or in progress", { skip }, () => {
  const r = run([
    runs(),
    runs(["queued", null]),
    runs(["in_progress", null]),
    runs(["completed", "success"]),
  ]);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.calls, 4);
});

test("a rerun still in progress outranks an older completed run", { skip }, () => {
  const r = run([
    runs(["completed", "failure"], ["in_progress", null]),
    runs(["completed", "success"]),
  ]);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.calls, 2);
});

test("stops on a red verify", { skip }, () => {
  const r = run([runs(["completed", "failure"])]);
  assert.equal(r.code, 1);
  assert.match(r.out, /::error::ci\.yml verify on .*: failure/);
});

test("rides out an API error", { skip }, () => {
  const r = run([null, runs(["completed", "success"])]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /::warning::wait-for-check: no readable answer/);
});

test("gives up after WAIT_TRIES", { skip }, () => {
  const r = run([runs(["in_progress", null])], { env: { WAIT_TRIES: "3" } });
  assert.equal(r.code, 2);
  assert.equal(r.calls, 3);
  assert.match(r.out, /did not finish/);
});

test("refuses a short sha and a missing token", { skip }, () => {
  assert.equal(run([runs()], { sha: "abc123" }).code, 3);
  assert.equal(run([runs()], { env: { GITHUB_TOKEN: "" } }).code, 3);
});
