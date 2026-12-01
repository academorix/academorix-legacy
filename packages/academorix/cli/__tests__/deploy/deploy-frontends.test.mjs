// node --test packages/academorix/cli/__tests__/deploy/deploy-frontends.test.mjs  (also in pnpm academorix test ci)
//
// Runs deploy-frontends.sh in a throwaway git checkout with pnpm, node, curl and infisical replaced
// by stubs that only log their arguments: nothing is built, uploaded or fetched. Proves each Worker
// step runs on its own: one step's failure stops that step only, every other step still runs and
// reports its rc, and the script exits non-zero once all have run.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const script = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../src/core/scripts/deploy/deploy-frontends.sh",
);
let tmp;
let repo;
let bin;

// A stub logs "<cwd basename> <name> <args>" and fails (rc 1) when that line matches $STUB_FAIL.
// When the line matches $STUB_DIRTY it first appends to each file in $STUB_DIRTY_FILES, as a Next
// build rewrites the committed next-env.d.ts.
const STUB = `#!/usr/bin/env bash
line="$(basename "$PWD") $(basename "$0") $*"
printf '%s\\n' "$line" >> "$STUB_LOG"
if [ -n "\${STUB_DIRTY:-}" ] && printf '%s' "$line" | grep -Eq -- "$STUB_DIRTY"; then
  for f in \${STUB_DIRTY_FILES:-}; do printf '%s\\n' "// rewritten by the build" >> "$f"; done
fi
if [ -n "\${STUB_FAIL:-}" ] && printf '%s' "$line" | grep -Eq -- "$STUB_FAIL"; then
  echo "stub: failing on purpose: $line" >&2
  exit 1
fi
exit 0
`;

const git = (...args) => {
  const r = spawnSync(
    "git",
    ["-c", "user.name=test", "-c", "user.email=test@example.invalid", ...args],
    {
      cwd: repo,
      encoding: "utf8",
      env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
    },
  );
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

before(() => {
  tmp = mkdtempSync(join(tmpdir(), "deploy-frontends-"));
  repo = join(tmp, "repo");
  bin = join(tmp, "bin");
  mkdirSync(join(repo, "packages/academorix/cli/src/core/scripts/deploy"), { recursive: true });
  copyFileSync(
    script,
    join(repo, "packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh"),
  );
  for (const app of [
    "apps/academorix/console",
    "apps/academorix/ops",
    "apps/academorix/landing",
    "apps/academorix/help",
    "apps/sites/renderer",
  ]) {
    mkdirSync(join(repo, app), { recursive: true });
    writeFileSync(join(repo, app, "wrangler.jsonc"), "{}\n");
  }
  for (const app of ["apps/academorix/landing", "apps/academorix/help", "apps/sites/renderer"])
    writeFileSync(join(repo, app, "next-env.d.ts"), "// type reference\n");
  mkdirSync(join(repo, "apps/academorix/landing/public/i18n"), { recursive: true });
  writeFileSync(join(repo, "apps/academorix/landing/public/i18n/en.json"), "{}\n");
  mkdirSync(join(tmp, "hooks"));
  git("init", "--quiet");
  git("config", "core.hooksPath", join(tmp, "hooks"));
  git("add", "-A");
  git("commit", "--quiet", "--no-gpg-sign", "-m", "fixture");
  mkdirSync(bin);
  for (const name of ["pnpm", "node", "curl", "infisical"]) {
    writeFileSync(join(bin, name), STUB);
    chmodSync(join(bin, name), 0o755);
  }
});

after(() => rmSync(tmp, { recursive: true, force: true }));

let runs = 0;
function deploy(args, fail = "", env = {}) {
  const log = join(tmp, `calls-${++runs}.log`);
  writeFileSync(log, "");
  const r = spawnSync(
    "bash",
    ["packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh", ...args],
    {
      cwd: repo,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        // vault() then takes the environment as already injected (no Infisical call).
        GITHUB_ACTIONS: "1",
        CLOUDFLARE_API_TOKEN: "stub-not-a-token",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        STUB_LOG: log,
        STUB_FAIL: fail,
        ...env,
      },
    },
  );
  return { rc: r.status, out: r.stdout + r.stderr, calls: readFileSync(log, "utf8") };
}

const summary = (out, step, rc) =>
  new RegExp(`^==   ${step}:\\s+rc=${rc} ${rc === 0 ? "ok" : "FAILED"}$`, "m").test(out);

test("all pass: every step reports rc=0 and the script exits 0", () => {
  const { rc, out, calls } = deploy(["staging", "all"]);
  assert.equal(rc, 0, out);
  for (const step of ["console", "operator", "landing", "help centre", "host routes"])
    assert.ok(summary(out, step, 0), `${step} rc=0 in:\n${out}`);
  assert.match(out, /^== summary \(staging, [0-9a-f]+\): rc=0$/m);
  assert.match(calls, /^landing pnpm exec opennextjs-cloudflare deploy --env staging$/m);
  assert.match(calls, /^docs pnpm exec opennextjs-cloudflare deploy --env staging$/m);
});

test("landing over its size budget: the help centre still deploys, rc is non-zero", () => {
  const { rc, out, calls } = deploy(
    ["staging", "all"],
    "deploy check-worker-size apps/academorix/landing$",
  );
  assert.equal(rc, 1, out);
  assert.match(out, /== landing: STOPPED — the Worker is over its size budget\./);
  // The landing stops at its own check: no smoke, no upload.
  assert.doesNotMatch(calls, /@academorix\/web smoke:cf/);
  assert.doesNotMatch(calls, /^landing pnpm exec opennextjs-cloudflare deploy/m);
  // Every other step ran to its end.
  assert.match(calls, /@academorix\/docs smoke:cf/);
  assert.match(calls, /^docs pnpm exec opennextjs-cloudflare deploy --env staging$/m);
  assert.match(calls, /deploy cf-host-routes academorix\.com/);
  assert.ok(summary(out, "landing", 1), out);
  for (const step of ["console", "operator", "help centre", "host routes"])
    assert.ok(summary(out, step, 0), `${step} rc=0 in:\n${out}`);
  assert.match(out, /^== summary \(staging, [0-9a-f]+\): rc=1$/m);
});

test("the academy websites are their own step: a landing failure does not reach them", () => {
  const { rc, out, calls } = deploy(
    ["staging", "sites"],
    "deploy check-worker-size apps/academorix/landing$",
  );
  assert.equal(rc, 0, out);
  assert.match(calls, /^sites pnpm exec opennextjs-cloudflare deploy --env staging$/m);
  assert.ok(summary(out, "sites", 0), out);
  assert.ok(summary(out, "sites routes", 0), out);
});

test("a step stops at its own first failure: a failed landing build is never size-checked", () => {
  const { rc, out, calls } = deploy(["staging", "all"], "@academorix/landing build:cf$");
  assert.equal(rc, 1, out);
  assert.doesNotMatch(calls, /deploy check-worker-size apps\/academorix\/landing/);
  assert.match(calls, /^docs pnpm exec opennextjs-cloudflare deploy --env staging$/m);
  assert.ok(summary(out, "landing", 1), out);
  assert.ok(summary(out, "help centre", 0), out);
});

test("a failed console no longer stops the ops console, landing and help centre", () => {
  const { rc, out, calls } = deploy(["staging", "all"], "@academorix/console build$");
  assert.equal(rc, 1, out);
  assert.doesNotMatch(calls, /^console pnpm exec wrangler deploy/m);
  assert.match(calls, /^ops pnpm exec wrangler deploy --env staging$/m);
  assert.match(calls, /^landing pnpm exec opennextjs-cloudflare deploy --env staging$/m);
  assert.match(calls, /^docs pnpm exec opennextjs-cloudflare deploy --env staging$/m);
  assert.ok(summary(out, "console", 1), out);
  for (const step of ["operator", "landing", "help centre", "host routes"])
    assert.ok(summary(out, step, 0), `${step} rc=0 in:\n${out}`);
});

test("two failures: both reported, every other step still runs", () => {
  const { rc, out } = deploy(
    ["staging", "all"],
    "deploy check-worker-size apps/academorix/(landing|docs)$",
  );
  assert.equal(rc, 1, out);
  assert.ok(summary(out, "landing", 1), out);
  assert.ok(summary(out, "help centre", 1), out);
  for (const step of ["console", "operator", "host routes"])
    assert.ok(summary(out, step, 0), `${step} rc=0 in:\n${out}`);
});

test("a failed landing build leaves a clean tree: the next staging sites run deploys", () => {
  const rewritten = [
    "apps/academorix/landing/next-env.d.ts",
    "apps/academorix/landing/public/i18n/en.json",
  ];
  const first = deploy(["staging", "web"], "@academorix/landing build:cf$", {
    STUB_DIRTY: "@academorix/landing build:cf$",
    STUB_DIRTY_FILES: rewritten.map((f) => join(repo, f)).join(" "),
  });
  assert.equal(first.rc, 1, first.out);
  assert.ok(summary(first.out, "landing", 1), first.out);
  assert.doesNotMatch(first.calls, /deploy check-worker-size apps\/academorix\/landing/);
  // The build did rewrite the files; the failed step put them back.
  assert.equal(git("status", "--porcelain", "--untracked-files=no"), "");
  const second = deploy(["staging", "sites"]);
  assert.equal(second.rc, 0, second.out);
  assert.doesNotMatch(second.out, /working tree has changes/);
  assert.match(second.calls, /^sites pnpm exec opennextjs-cloudflare deploy --env staging$/m);
  assert.ok(summary(second.out, "sites", 0), second.out);
});

test("a failed academy sites build puts its next-env.d.ts back too", () => {
  const { rc, out } = deploy(["staging", "sites"], "@academorix/sites-renderer build:cf$", {
    STUB_DIRTY: "@academorix/sites-renderer build:cf$",
    STUB_DIRTY_FILES: join(repo, "apps/sites/renderer/next-env.d.ts"),
  });
  assert.equal(rc, 1, out);
  assert.ok(summary(out, "sites", 1), out);
  assert.equal(git("status", "--porcelain", "--untracked-files=no"), "");
});

test("an unknown target stops before any step", () => {
  const { rc, out, calls } = deploy(["staging", "nope"]);
  assert.equal(rc, 1, out);
  assert.match(out, /target must be console, web, docs, operator, sites or all/);
  assert.doesNotMatch(calls, /build/);
});
