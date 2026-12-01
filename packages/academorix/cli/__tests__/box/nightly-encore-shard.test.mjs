// nightly-encore-shard.sh (ACA-2934 r3): the script parses (`bash -n`), --dry-run prints the fail-mode command and the
// copy without running either, the path guards refuse a bad shard or OUT, and a run with a fake `encore` on PATH
// passes the guard mode and the shard through, copies only a list this run wrote, and keeps encore's exit code.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../src/core/scripts/box/nightly-encore-shard.sh",
);
const dir = mkdtempSync(join(tmpdir(), "nightly-encore-shard-test-"));
after(() => rmSync(dir, { recursive: true, force: true }));

/** A fake checkout: services/encore.app, so the script accepts it as the worktree. */
function worktree() {
  const root = mkdtempSync(join(dir, "wt-"));
  mkdirSync(join(root, "services"));
  writeFileSync(join(root, "services", "encore.app"), "{}\n");
  return root;
}

// A fake `encore`: records its arguments, the guard mode and the shard, writes the list, exits FAKE_RC.
const bin = join(dir, "bin");
mkdirSync(bin);
writeFileSync(
  join(bin, "encore"),
  `#!/usr/bin/env bash
printf 'args=%s guard=%s shard=%s cwd=%s\\n' "$*" "\${ACA_2934_SUBSCRIBER_GUARD:-unset}" "\${VITEST_SHARD:-unset}" "$PWD" >> "$FAKE_LOG"
[ "\${FAKE_NO_REPORT:-}" = 1 ] || printf '{"offenders":[]}\\n' > .test-subscriptions-report.json
exit "\${FAKE_RC:-0}"
`,
);
chmodSync(join(bin, "encore"), 0o755);
// A fake prefix (stands in for box-heavy): records that it ran, then runs the rest.
writeFileSync(
  join(bin, "fake-heavy"),
  `#!/usr/bin/env bash
echo "heavy $*" >> "$FAKE_LOG"
[ "$1" = -- ] && shift
exec "$@"
`,
);
chmodSync(join(bin, "fake-heavy"), 0o755);

function run(args, extra = {}) {
  const log = join(dir, `log-${Math.random().toString(36).slice(2)}.txt`);
  writeFileSync(log, "");
  const r = spawnSync("bash", [SCRIPT, ...args], {
    encoding: "utf8",
    env: { PATH: `${bin}:${process.env.PATH}`, FAKE_LOG: log, ...extra },
  });
  return { ...r, log: readFileSync(log, "utf8") };
}

test("bash -n: the script parses", () => {
  const r = spawnSync("bash", ["-n", SCRIPT], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("--dry-run prints the fail-mode command with the prefix and the copy, and runs neither", () => {
  const root = worktree();
  const out = join(dir, "out-dry");
  const r = run([
    "--dry-run",
    "--worktree",
    root,
    "2/4",
    out,
    "--",
    "fake-heavy",
    "--",
    "mise",
    "exec",
    "--",
  ]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(
    r.stdout,
    /^ACA_2934_SUBSCRIBER_GUARD=fail VITEST_SHARD=2\/4 fake-heavy -- mise exec -- encore test$/m,
  );
  assert.match(r.stdout, /^cd .*\/services$/m);
  assert.match(
    r.stdout,
    /^cp .*\/services\/\.test-subscriptions-report\.json .*\/out-dry\/subscriber-guard-2\.json$/m,
  );
  assert.equal(r.log, "", "nothing ran");
  assert.equal(existsSync(out), false, "OUT not created on a dry run");
});

test("refuses a bad shard, an empty, relative or root OUT, a .. in OUT, and a worktree without services", () => {
  const root = worktree();
  const cases = [
    ["--worktree", root, "4", join(dir, "o")],
    ["--worktree", root, "0/4", join(dir, "o")],
    ["--worktree", root, "5/4", join(dir, "o")],
    ["--worktree", root, "1/4", ""],
    ["--worktree", root, "1/4", "relative/out"],
    ["--worktree", root, "1/4", "/"],
    ["--worktree", root, "1/4", "//"],
    ["--worktree", root, "1/4", `${dir}/../escape`],
    ["--worktree", dir, "1/4", join(dir, "o")],
    ["--worktree", root, "1/4", join(dir, "o"), "fake-heavy"],
  ];
  for (const args of cases) {
    const r = run(args);
    assert.equal(r.status, 2, `${JSON.stringify(args)}: ${r.stdout}${r.stderr}`);
    assert.equal(r.log, "", `${JSON.stringify(args)}: nothing ran`);
  }
});

test("runs encore test in services with the guard in fail mode, copies the list, keeps the exit code", () => {
  const root = worktree();
  const out = join(dir, "out-run", "nested");
  const r = run(["--worktree", root, "3/4", out, "--", "fake-heavy", "--"], { FAKE_RC: "7" });
  assert.equal(r.status, 7, r.stderr);
  assert.match(r.log, /^heavy -- encore test$/m);
  assert.match(r.log, /^args=test guard=fail shard=3\/4 cwd=.*\/services$/m);
  assert.equal(readFileSync(join(out, "subscriber-guard-3.json"), "utf8"), '{"offenders":[]}\n');
});

test("no prefix: encore test runs directly", () => {
  const root = worktree();
  const out = join(dir, "out-plain");
  const r = run(["--worktree", root, "1/4", out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.log, /^args=test guard=fail shard=1\/4 /m);
  assert.ok(existsSync(join(out, "subscriber-guard-1.json")));
});

test("a list older than the run is stale and not copied; a missing list is a warning, not a failure", () => {
  const root = worktree();
  const report = join(root, "services", ".test-subscriptions-report.json");
  writeFileSync(report, '{"offenders":["old"]}\n');
  utimesSync(report, new Date(Date.now() - 3600_000), new Date(Date.now() - 3600_000));
  const out = join(dir, "out-stale");
  const r = run(["--worktree", root, "4/4", out], { FAKE_NO_REPORT: "1" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /stale/);
  assert.equal(existsSync(join(out, "subscriber-guard-4.json")), false);

  const root2 = worktree();
  const r2 = run(["--worktree", root2, "4/4", out], { FAKE_NO_REPORT: "1", FAKE_RC: "1" });
  assert.equal(r2.status, 1);
  assert.match(r2.stderr, /wrote no subscriber-guard list/);
});
