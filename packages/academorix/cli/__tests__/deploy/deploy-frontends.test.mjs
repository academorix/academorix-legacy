// node --test packages/academorix/cli/__tests__/deploy/deploy-frontends.test.mjs  (also in pnpm ci:scripts:test)
//
// Runs deploy-frontends.sh in a throwaway git checkout with pnpm, node, curl and infisical replaced
// by stubs that only log their arguments: nothing is built, uploaded or fetched. Proves each Worker
// step runs on its own: one step's failure stops that step only, every other step still runs and
// reports its rc, and the script exits non-zero once all have run. It also proves the edge target
// (ACA-2088): staging runs bindings check -> deploy -> route check-only -> route apply, in that order,
// and nothing after a failed step; production (CTO 29 Nov, ACA-2864 r2) runs the bindings check and the
// deploy only, with zero route commands; every other environment runs no command at all. ACA-2864: Oversight is
// a staging-only target, `--plan` lists the steps a run would take without running any, and
// DEPLOY_SECRETS_IN_ENV (box 1's wrapper, packages/academorix/cli/src/core/scripts/box/academorix-deploy-frontends) takes the keys from the
// environment: no Infisical call, no typed-commit prompt.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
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
const FILE_ACCOUNT = "0123456789abcdef0123456789abcdef";
const ENV_ACCOUNT = "fedcba9876543210fedcba9876543210";

// A stub logs "<cwd basename> <name> <args>" and fails (rc 1) when that line matches $STUB_FAIL.
// When the line matches $STUB_DIRTY it first appends to each file in $STUB_DIRTY_FILES, as a Next
// build rewrites the committed next-env.d.ts.
const STUB = `#!/usr/bin/env bash
line="$(basename "$PWD") $(basename "$0") $*"
printf '%s\\n' "$line" >> "$STUB_LOG"
if [ -n "\${STUB_ENV_LOG:-}" ]; then printf '%s %s\\n' "$*" "\${CLOUDFLARE_ACCOUNT_ID:-}" >> "$STUB_ENV_LOG"; fi
case " $* " in *" wrangler "*) printf '%s\\t%s\\n' "$PWD" "$*" >> "$STUB_LOG.cwd" ;; esac
if [ -n "\${VITE_OVERSIGHT_MODE:-}" ]; then
  printf '%s mode=%s build=%s\\n' "$line" "$VITE_OVERSIGHT_MODE" "\${OVERSIGHT_BUILD_ID:-}" >> "$STUB_LOG.env"
fi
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
    "apps/academorix/venue",
    "apps/academorix/ops",
    "apps/oversight/oversight",
    "apps/academorix/landing",
    "apps/academorix/docs",
    "apps/sites/sites",
  ]) {
    mkdirSync(join(repo, app), { recursive: true });
    writeFileSync(join(repo, app, "wrangler.jsonc"), "{}\n");
  }
  for (const app of ["apps/academorix/landing", "apps/academorix/docs", "apps/sites/sites"])
    writeFileSync(join(repo, app, "next-env.d.ts"), "// type reference\n");
  // The edge app: its wrangler.jsonc names the Cloudflare account (an id, not a secret).
  mkdirSync(join(repo, "workers/platform/edge"), { recursive: true });
  writeFileSync(
    join(repo, "workers/platform/edge/wrangler.jsonc"),
    `{\n  "name": "academorix-edge",\n  "account_id": "${FILE_ACCOUNT}", // an id, not a secret\n}\n`,
  );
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
  // A name given as `undefined` is left out of the environment altogether.
  const r = spawnSync(
    "bash",
    ["packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh", ...args],
    {
      cwd: repo,
      encoding: "utf8",
      env: Object.fromEntries(
        Object.entries({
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
        }).filter(([, v]) => v !== undefined),
      ),
    },
  );
  const envLog = `${log}.env`;
  const cwdLog = `${log}.cwd`;
  return {
    // Each wrangler call as [working directory, arguments].
    wranglerCwds: existsSync(cwdLog)
      ? readFileSync(cwdLog, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => l.split("\t"))
      : [],
    rc: r.status,
    out: r.stdout + r.stderr,
    calls: readFileSync(log, "utf8"),
    oversightEnv: existsSync(envLog) ? readFileSync(envLog, "utf8") : "",
  };
}

const summary = (out, step, rc) =>
  new RegExp(`^==   ${step}:\\s+rc=${rc} ${rc === 0 ? "ok" : "FAILED"}$`, "m").test(out);

test("all pass: every step reports rc=0 and the script exits 0", () => {
  const { rc, out, calls } = deploy(["staging", "all"]);
  assert.equal(rc, 0, out);
  for (const step of ["console", "operator", "oversight", "landing", "help centre", "host routes"])
    assert.ok(summary(out, step, 0), `${step} rc=0 in:\n${out}`);
  assert.match(out, /^== summary \(staging, [0-9a-f]+\): rc=0$/m);
  assert.match(calls, /^landing pnpm exec opennextjs-cloudflare deploy --env staging$/m);
  assert.match(calls, /^docs pnpm exec opennextjs-cloudflare deploy --env staging$/m);
  // `all` never carries the edge: no edge deploy and no route command (ACA-2088).
  assert.doesNotMatch(calls, /cf-edge-routes|cf-edge-bindings|^edge /m);
});

test("landing over its size budget: the help centre still deploys, rc is non-zero", () => {
  const { rc, out, calls } = deploy(
    ["staging", "all"],
    "node packages/academorix/cli/bin/academorix\\.mjs deploy check-worker-size apps/academorix/landing$",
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
    "check-worker-size apps/academorix/landing$",
  );
  assert.equal(rc, 0, out);
  assert.match(calls, /^sites pnpm exec opennextjs-cloudflare deploy --env staging$/m);
  assert.ok(summary(out, "sites", 0), out);
  assert.ok(summary(out, "sites routes", 0), out);
});

test("a step stops at its own first failure: a failed landing build is never size-checked", () => {
  const { rc, out, calls } = deploy(["staging", "all"], "@academorix/landing build:cf$");
  assert.equal(rc, 1, out);
  assert.doesNotMatch(calls, /check-worker-size apps\/academorix\/landing/);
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
    "check-worker-size apps/academorix/(landing|docs)$",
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
  assert.doesNotMatch(first.calls, /check-worker-size apps\/academorix\/landing/);
  // The build did rewrite the files; the failed step put them back.
  assert.equal(git("status", "--porcelain", "--untracked-files=no"), "");
  const second = deploy(["staging", "sites"]);
  assert.equal(second.rc, 0, second.out);
  assert.doesNotMatch(second.out, /working tree has changes/);
  assert.match(second.calls, /^sites pnpm exec opennextjs-cloudflare deploy --env staging$/m);
  assert.ok(summary(second.out, "sites", 0), second.out);
});

test("a failed academy sites build puts its next-env.d.ts back too", () => {
  const { rc, out } = deploy(["staging", "sites"], "@academorix/sites build:cf$", {
    STUB_DIRTY: "@academorix/sites build:cf$",
    STUB_DIRTY_FILES: join(repo, "apps/sites/sites/next-env.d.ts"),
  });
  assert.equal(rc, 1, out);
  assert.ok(summary(out, "sites", 1), out);
  assert.equal(git("status", "--porcelain", "--untracked-files=no"), "");
});

test("an unknown target stops before any step", () => {
  const { rc, out, calls } = deploy(["staging", "nope"]);
  assert.equal(rc, 1, out);
  assert.match(
    out,
    /target must be console, venue, web, docs, operator, oversight, sites, edge or all/,
  );
  assert.doesNotMatch(calls, /build/);
});

// ACA-2864: Oversight goes to staging, and only staging.
const STAGING_OVERSIGHT_DEPLOY =
  /^oversight pnpm exec wrangler deploy --env staging --var BUILD_ID:[0-9a-f]+ --var API_ORIGIN:https:\/\/staging\.api\.academorix\.com --var AUTH_ORIGIN:https:\/\/staging\.console\.academorix\.com$/m;

test("staging oversight deploys the staging Worker from a production-mode build", () => {
  const { rc, out, calls, oversightEnv } = deploy(["staging", "oversight"]);
  assert.equal(rc, 0, out);
  assert.match(calls, /^repo pnpm --filter @academorix\/oversight build$/m);
  assert.match(calls, STAGING_OVERSIGHT_DEPLOY);
  // The demo is the build's default: the production mode and the commit id are passed explicitly.
  assert.match(oversightEnv, /mode=production build=[0-9a-f]+$/m);
  assert.doesNotMatch(oversightEnv, /mode=demo/);
  assert.ok(summary(out, "oversight", 0), out);
  // Only Oversight (and the host-routes check every staging run ends with) ran.
  assert.doesNotMatch(calls, /@academorix\/(console|operator|web|docs|sites) build/);
  assert.doesNotMatch(calls, /opennextjs-cloudflare/);
});

test("staging oversight runs wrangler from the folder that holds the Oversight Worker config", () => {
  const { rc, out, wranglerCwds } = deploy(["staging", "oversight"]);
  assert.equal(rc, 0, out);
  const deploys = wranglerCwds.filter(([, args]) => /wrangler deploy --env staging/.test(args));
  assert.equal(deploys.length, 1, JSON.stringify(wranglerCwds));
  const [cwd] = deploys[0];
  // apps/oversight is the product folder only; the Worker (and its wrangler.jsonc) is apps/oversight/oversight.
  assert.ok(cwd.endsWith(join("apps", "oversight", "oversight")), cwd);
  assert.ok(existsSync(join(cwd, "wrangler.jsonc")), cwd);
});

test("staging all runs every wrangler step from a folder with a wrangler.jsonc", () => {
  const { rc, out, wranglerCwds } = deploy(["staging", "all"]);
  assert.equal(rc, 0, out);
  assert.ok(wranglerCwds.length > 0, out);
  for (const [cwd, args] of wranglerCwds)
    assert.ok(existsSync(join(cwd, "wrangler.jsonc")), `${args} ran in ${cwd}`);
});

test("staging all includes oversight, between the ops console and the landing", () => {
  const { rc, out, calls } = deploy(["staging", "all"]);
  assert.equal(rc, 0, out);
  assert.match(calls, STAGING_OVERSIGHT_DEPLOY);
  assert.ok(summary(out, "oversight", 0), out);
  const steps = out.matchAll(/^== (console|operator|oversight|landing|help centre): ok$/gm);
  const order = Array.from(steps, (m) => m[1]);
  assert.deepEqual(order, ["console", "operator", "oversight", "landing", "help centre"]);
});

// ACA-2653 R4 (ADR 0079 decisions 2 and 9): Venue is its own Worker, deployed before the console that binds it.
test("staging venue builds the app and deploys its Worker from the folder that holds its wrangler.jsonc", () => {
  const { rc, out, calls, wranglerCwds } = deploy(["staging", "venue"]);
  assert.equal(rc, 0, out);
  assert.match(calls, /^repo pnpm --filter @academorix\/venue-app build$/m);
  assert.match(calls, /^venue pnpm exec wrangler deploy --env staging$/m);
  const deploys = wranglerCwds.filter(([, args]) => /wrangler deploy --env staging/.test(args));
  assert.equal(deploys.length, 1, JSON.stringify(wranglerCwds));
  assert.ok(deploys[0][0].endsWith(join("apps", "academorix", "venue")), deploys[0][0]);
  assert.ok(summary(out, "venue", 0), out);
  // Only Venue (and the host-routes check every staging run ends with) ran.
  assert.doesNotMatch(calls, /@academorix\/(console|operator|oversight|web|docs|sites) build/);
  assert.doesNotMatch(calls, /opennextjs-cloudflare/);
});

test("all deploys Venue before the console in every environment that has one, and never a preview", () => {
  for (const envName of ["staging", "staging-aws", "dev", "prod"]) {
    const { rc, out, calls } = deploy([envName, "all"]);
    assert.equal(rc, 0, out);
    const order = Array.from(out.matchAll(/^== (venue|console): ok$/gm), (m) => m[1]);
    assert.deepEqual(order, ["venue", "console"], envName);
    const wrangler = calls
      .split("\n")
      .filter((l) => /^(venue|console) pnpm exec wrangler deploy/.test(l));
    assert.deepEqual(
      wrangler.map((l) => l.split(" ")[0]),
      ["venue", "console"],
      envName,
    );
  }
  const preview = deploy(["preview", "all", "--pr", "7"]);
  assert.equal(preview.rc, 0, preview.out);
  assert.doesNotMatch(preview.out, /== venue/);
  assert.doesNotMatch(preview.calls, /venue-app/);
  const asked = deploy(["preview", "venue", "--pr", "7"]);
  assert.equal(asked.rc, 1, asked.out);
  assert.match(asked.out, /preview has no venue deploy/);
  assert.equal(asked.calls, "", "refused before any command ran");
});

test("each environment names its own Venue Worker: --env as the console's, none on prod", () => {
  const wanted = {
    prod: /^venue pnpm exec wrangler deploy$/m,
    "staging-aws": /^venue pnpm exec wrangler deploy --env staging-aws$/m,
    dev: /^venue pnpm exec wrangler deploy --env dev$/m,
  };
  for (const [envName, re] of Object.entries(wanted)) {
    const { rc, out, calls } = deploy([envName, "venue"]);
    assert.equal(rc, 0, out);
    assert.match(calls, re, envName);
  }
});

test("a failed Venue build stops that step only: the console still deploys, rc is non-zero", () => {
  const { rc, out, calls } = deploy(["staging", "all"], "@academorix/venue-app build$");
  assert.equal(rc, 1, out);
  assert.doesNotMatch(calls, /^venue pnpm exec wrangler deploy/m);
  assert.match(calls, /^console pnpm exec wrangler deploy --env staging$/m);
  assert.ok(summary(out, "venue", 1), out);
  for (const step of ["console", "operator", "landing", "help centre", "host routes"])
    assert.ok(summary(out, step, 0), `${step} rc=0 in:\n${out}`);
});

test("a failed oversight build stops that step only", () => {
  const { rc, out, calls } = deploy(["staging", "all"], "@academorix/oversight build$");
  assert.equal(rc, 1, out);
  assert.doesNotMatch(calls, /^oversight pnpm exec wrangler deploy/m);
  assert.ok(summary(out, "oversight", 1), out);
  for (const step of ["console", "operator", "landing", "help centre", "host routes"])
    assert.ok(summary(out, step, 0), `${step} rc=0 in:\n${out}`);
});

test("production keeps oversight off: not in prod all, and refused before anything runs", () => {
  const all = deploy(["prod", "all"]);
  assert.equal(all.rc, 0, all.out);
  assert.doesNotMatch(all.calls, /oversight/);
  assert.doesNotMatch(all.out, /== oversight/);
  const asked = deploy(["prod", "oversight"]);
  assert.equal(asked.rc, 1, asked.out);
  assert.match(asked.out, /oversight deploys to staging only \(ACA-2864\)/);
  assert.match(asked.out, /prod has no oversight deploy/);
  assert.equal(asked.calls, "", "refused before any command ran");
});

test("oversight is refused on dev, staging-aws and preview, and is not in their all", () => {
  for (const args of [["dev"], ["staging-aws"], ["preview", "--pr", "7"]]) {
    const asked = deploy([args[0], "oversight", ...args.slice(1)]);
    assert.equal(asked.rc, 1, asked.out);
    assert.match(asked.out, /oversight deploys to staging only/);
    assert.equal(asked.calls, "", "refused before any command ran");
  }
  for (const env of ["dev", "staging-aws"]) {
    const all = deploy([env, "all"]);
    assert.equal(all.rc, 0, all.out);
    assert.doesNotMatch(all.calls, /oversight/);
  }
});

// --- the edge target (ACA-2088): the staging route step ---------------------------------------------

const EDGE = {
  bindings:
    /^repo node packages\/academorix\/cli\/src\/core\/scripts\/deploy\/cf-edge-bindings\.mjs staging$/m,
  deploy: /^edge pnpm exec wrangler deploy --env staging$/m,
  check:
    /^repo node packages\/academorix\/cli\/src\/core\/scripts\/deploy\/cf-edge-routes\.script\.mjs staging --check-only$/m,
  apply:
    /^repo node packages\/academorix\/cli\/src\/core\/scripts\/deploy\/cf-edge-routes\.script\.mjs staging$/m,
};
const at = (calls, re) => calls.search(re);

test("edge, staging: bindings check, deploy, route check-only, then the real route run, in that order", () => {
  const { rc, out, calls } = deploy(["staging", "edge"]);
  assert.equal(rc, 0, out);
  const order = [EDGE.bindings, EDGE.deploy, EDGE.check, EDGE.apply].map((re) => at(calls, re));
  assert.ok(
    order.every((i) => i >= 0),
    `all four commands ran:\n${calls}`,
  );
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
    `in order:\n${calls}`,
  );
  // Exactly one check-only and one apply: the apply line carries no flag.
  assert.equal(calls.match(/cf-edge-routes\.script\.mjs/g).length, 2);
  assert.ok(summary(out, "edge", 0), out);
  // Nothing else of the frontends ran: the edge needs no build.
  assert.doesNotMatch(calls, /build|opennextjs-cloudflare/);
  // The token is injected by vault(), never printed.
  assert.doesNotMatch(out, /stub-not-a-token/);
  // The generic zone route write is not part of an edge deploy.
  assert.doesNotMatch(calls, /cf-host-routes/);
});

test("edge, staging: the route step gets the account id from workers/platform/edge/wrangler.jsonc, or /ci's own", () => {
  const log = join(tmp, "env-file.log");
  writeFileSync(log, "");
  assert.equal(
    deploy(["staging", "edge"], "", { STUB_ENV_LOG: log, CLOUDFLARE_ACCOUNT_ID: "" }).rc,
    0,
  );
  const lines = readFileSync(log, "utf8").split("\n");
  for (const line of lines.filter((l) => l.includes("cf-edge-")))
    assert.ok(line.endsWith(` ${FILE_ACCOUNT}`), line);
  assert.equal(lines.filter((l) => l.includes("cf-edge-")).length, 3);
  const log2 = join(tmp, "env-set.log");
  writeFileSync(log2, "");
  assert.equal(
    deploy(["staging", "edge"], "", { STUB_ENV_LOG: log2, CLOUDFLARE_ACCOUNT_ID: ENV_ACCOUNT }).rc,
    0,
  );
  for (const line of readFileSync(log2, "utf8")
    .split("\n")
    .filter((l) => l.includes("cf-edge-")))
    assert.ok(line.endsWith(` ${ENV_ACCOUNT}`), line);
});

test("edge, staging: a refused or unreadable check-only means no real route run, and the step fails", () => {
  const { rc, out, calls } = deploy(
    ["staging", "edge"],
    "cf-edge-routes\\.script\\.mjs staging --check-only$",
  );
  assert.equal(rc, 1, out);
  assert.match(calls, EDGE.deploy);
  assert.match(calls, EDGE.check);
  assert.doesNotMatch(calls, EDGE.apply);
  assert.doesNotMatch(calls, /cf-host-routes/);
  assert.equal(calls.match(/cf-edge-routes\.script\.mjs/g).length, 1);
  assert.match(out, /== edge: STOPPED — the route plan was refused/);
  assert.ok(summary(out, "edge", 1), out);
  assert.match(out, /^== summary \(staging, [0-9a-f]+\): rc=1$/m);
});

test("edge, staging: a failed real route run fails the edge target", () => {
  const { rc, out, calls } = deploy(["staging", "edge"], "cf-edge-routes\\.script\\.mjs staging$");
  assert.equal(rc, 1, out);
  assert.match(calls, EDGE.check);
  assert.match(calls, EDGE.apply);
  assert.doesNotMatch(calls, /cf-host-routes/);
  assert.ok(summary(out, "edge", 1), out);
});

test("edge, staging: a failed edge deploy means no route step at all", () => {
  const { rc, out, calls } = deploy(["staging", "edge"], "wrangler deploy --env staging$");
  assert.equal(rc, 1, out);
  assert.match(calls, EDGE.bindings);
  assert.match(calls, EDGE.deploy);
  assert.doesNotMatch(calls, /cf-edge-routes|cf-host-routes/);
  assert.ok(summary(out, "edge", 1), out);
});

test("edge, staging: a failed bindings check stops before the deploy and the routes", () => {
  const { rc, out, calls } = deploy(["staging", "edge"], "cf-edge-bindings\\.mjs staging$");
  assert.equal(rc, 1, out);
  assert.doesNotMatch(calls, /wrangler deploy|cf-edge-routes|cf-host-routes/);
  assert.ok(summary(out, "edge", 1), out);
});

for (const [envName, extra] of [
  ["staging-aws", []],
  ["dev", []],
  ["preview", ["--pr", "7"]],
]) {
  test(`edge, ${envName}: refused before any command runs, so zero route commands`, () => {
    const { rc, out, calls } = deploy([envName, "edge", ...extra]);
    assert.equal(rc, 1, out);
    assert.equal(calls, "", `no command ran:\n${calls}`);
    assert.doesNotMatch(out, /== edge: /);
  });
}

// --- the production edge (CTO 29 Nov, ACA-2864 r2): deploy only, never a route command ---------------

const PROD_EDGE = {
  bindings:
    /^repo node packages\/academorix\/cli\/src\/core\/scripts\/deploy\/cf-edge-bindings\.mjs production$/m,
  deploy: /^edge pnpm exec wrangler deploy --env $/m,
};

test("edge, prod: bindings check and the top-level deploy, then it stops: zero route commands", () => {
  const { rc, out, calls } = deploy(["prod", "edge"]);
  assert.equal(rc, 0, out);
  const order = [PROD_EDGE.bindings, PROD_EDGE.deploy].map((re) => at(calls, re));
  assert.ok(
    order.every((i) => i >= 0),
    `both commands ran:\n${calls}`,
  );
  assert.ok(order[0] < order[1], `bindings check before the deploy:\n${calls}`);
  // Zero route commands of any kind: no edge route step (check-only or real), no host or sites routes.
  assert.doesNotMatch(calls, /cf-edge-routes|cf-host-routes|--check-only/);
  // Exactly one wrangler command, the production one: never the staging Worker, never a declared block.
  assert.equal(calls.match(/wrangler/g).length, 1, calls);
  assert.doesNotMatch(calls, /--env (staging|declared)/);
  assert.match(out, /== edge: production is deploy only: no route step here/);
  assert.ok(summary(out, "edge", 0), out);
  assert.doesNotMatch(out, /stub-not-a-token/);
  // Nothing else of the frontends ran: the edge needs no build.
  assert.doesNotMatch(calls, /build|opennextjs-cloudflare/);
});

test("edge, prod: the bindings check reads the production block, with the account id from the file or /ci", () => {
  const log = join(tmp, "prod-edge-env.log");
  writeFileSync(log, "");
  assert.equal(
    deploy(["prod", "edge"], "", { STUB_ENV_LOG: log, CLOUDFLARE_ACCOUNT_ID: "" }).rc,
    0,
  );
  const lines = readFileSync(log, "utf8")
    .split("\n")
    .filter((l) => l.includes("cf-edge-"));
  assert.deepEqual(lines, [
    `packages/academorix/cli/src/core/scripts/deploy/cf-edge-bindings.mjs production ${FILE_ACCOUNT}`,
  ]);
});

test("edge, prod: a failed bindings check stops before the deploy; a failed deploy fails the step", () => {
  const bindings = deploy(["prod", "edge"], "cf-edge-bindings\\.mjs production$");
  assert.equal(bindings.rc, 1, bindings.out);
  assert.doesNotMatch(bindings.calls, /wrangler|cf-edge-routes|cf-host-routes/);
  assert.ok(summary(bindings.out, "edge", 1), bindings.out);
  const deployed = deploy(["prod", "edge"], "wrangler deploy --env $");
  assert.equal(deployed.rc, 1, deployed.out);
  assert.match(deployed.calls, PROD_EDGE.deploy);
  assert.doesNotMatch(deployed.calls, /cf-edge-routes|cf-host-routes/);
  assert.ok(summary(deployed.out, "edge", 1), deployed.out);
});

test("edge, prod: the route step is unreachable in the script: it returns before it and refuses anything but staging", () => {
  const src = readFileSync(script, "utf8");
  const body = (name) => {
    const m = new RegExp(`^${name}\\(\\) \\{\\n([\\s\\S]*?)^\\}`, "m").exec(src);
    assert.ok(m, `${name} is defined`);
    return m[1];
  };
  // edge_routes opens with the staging guard, before anything else.
  assert.match(
    body("edge_routes").split("\n")[0],
    /^\s*\[\[ \$env_name == staging \]\] \|\| \{.*return 1; \}$/,
  );
  // deploy_edge returns on prod before its only call of edge_routes.
  const edge = body("deploy_edge");
  const stop = edge.indexOf("if [[ $env_name == prod ]]; then");
  assert.ok(stop >= 0, edge);
  assert.ok(edge.indexOf("return 0", stop) < edge.indexOf("edge_routes"), edge);
  assert.equal(src.match(/^\s*edge_routes "\$account"$/gm).length, 1);
  // The only cf-edge-routes commands name staging.
  for (const line of src
    .split("\n")
    .filter((l) => /cf-edge-routes\.script\.mjs /.test(l) && !l.trimStart().startsWith("#")))
    assert.match(line, /cf-edge-routes\.script\.mjs staging/, line);
});

test("production and every other environment never run the route step from an `all` deploy", () => {
  for (const envName of ["prod", "staging-aws", "dev"]) {
    const { calls } = deploy([envName, "all"]);
    assert.doesNotMatch(calls, /cf-edge-routes|cf-edge-bindings|^edge /m, envName);
  }
});

// --- --plan and DEPLOY_SECRETS_IN_ENV (ACA-2864): what the box wrapper's dry run and settings files rely on ---

// A plan needs no token, no Infisical and no CI marker: it reads nothing and runs nothing.
const NO_SECRETS = { GITHUB_ACTIONS: "", CLOUDFLARE_API_TOKEN: "", DEPLOY_SECRETS_IN_ENV: "" };
function plan(args) {
  const r = deploy([...args, "--plan"], "", NO_SECRETS);
  const lines = Array.from(r.out.matchAll(/^plan: (.+)$/gm), (m) => m[1]);
  return { ...r, steps: lines.slice(1, -1) };
}
const stepName = (line) => line.replace(/ \(target [a-z]+\)$/, "");

test("--plan: staging all lists venue, console, ops console, oversight, landing, help centre and the host routes", () => {
  const { rc, out, calls, steps } = plan(["staging", "all"]);
  assert.equal(rc, 0, out);
  assert.deepEqual(steps, [
    "venue",
    "console",
    "operator",
    "oversight",
    "landing (target web)",
    "help centre (target docs)",
    "host routes",
  ]);
  assert.equal(calls, "", "a plan runs no command at all");
  assert.doesNotMatch(out, /deploying|== /);
});

test("--plan: sites, edge and oversight on staging list their own steps, the edge ends with its route step", () => {
  assert.deepEqual(plan(["staging", "sites"]).steps, ["sites", "host routes", "sites routes"]);
  assert.deepEqual(plan(["staging", "edge"]).steps, ["edge", "edge route step"]);
  assert.deepEqual(plan(["staging", "oversight"]).steps, ["oversight", "host routes"]);
  assert.deepEqual(plan(["staging", "venue"]).steps, ["venue", "host routes"]);
});

test("--plan: production lists no oversight and no edge route step, and refuses oversight when asked", () => {
  for (const target of ["all", "sites"]) {
    const { rc, out, calls, steps } = plan(["prod", target]);
    assert.equal(rc, 0, out);
    assert.doesNotMatch(steps.join("\n"), /oversight|edge/);
    assert.equal(calls, "");
  }
  const asked = deploy(["prod", "oversight", "--plan"], "", NO_SECRETS);
  assert.equal(asked.rc, 1, asked.out);
  assert.equal(asked.calls, "");
  assert.doesNotMatch(asked.out, /^plan: /m);
});

test("--plan: production edge lists the deploy alone, with no route step", () => {
  const { rc, out, calls, steps } = plan(["prod", "edge"]);
  assert.equal(rc, 0, out);
  assert.deepEqual(steps, ["edge"]);
  assert.equal(calls, "");
});

test("--plan lists exactly the steps a real run reports, in the same order", () => {
  const cases = [
    ["staging", "all"],
    ["staging", "sites"],
    ["staging", "edge"],
    ["staging", "oversight"],
    ["staging", "web"],
    ["prod", "all"],
    ["prod", "sites"],
    ["prod", "edge"],
    ["dev", "all"],
    ["staging-aws", "all"],
  ];
  for (const args of cases) {
    const planned = plan(args)
      .steps.map(stepName)
      .filter((s) => s !== "edge route step");
    const { out } = deploy(args);
    const ran = Array.from(out.matchAll(/^==   (.+?):\s+rc=\d+ /gm), (m) => m[1]);
    assert.deepEqual(planned, ran, `${args.join(" ")}:\n${out}`);
  }
});

test("DEPLOY_SECRETS_IN_ENV: the keys are taken from the environment, with no Infisical call and no prompt", () => {
  const box = { GITHUB_ACTIONS: "", DEPLOY_SECRETS_IN_ENV: "1" };
  for (const args of [
    ["staging", "all"],
    ["prod", "all"],
  ]) {
    const { rc, out, calls } = deploy(args, "", box);
    assert.equal(rc, 0, out);
    assert.doesNotMatch(calls, /infisical/);
    assert.doesNotMatch(out, /Type the commit|aborted/);
    assert.doesNotMatch(out, /stub-not-a-token/);
  }
});

test("DEPLOY_SECRETS_IN_ENV without the token: refused before any build, naming the box's own vault", () => {
  const { rc, out, calls } = deploy(["staging", "all"], "", {
    GITHUB_ACTIONS: "",
    DEPLOY_SECRETS_IN_ENV: "1",
    CLOUDFLARE_API_TOKEN: undefined,
  });
  assert.equal(rc, 1, out);
  assert.match(
    out,
    /CLOUDFLARE_API_TOKEN missing in the environment \(box wrapper: Infisical staging:\/box\/deploy\)/,
  );
  assert.doesNotMatch(calls, /infisical|build|wrangler/);
});

test("without CI and without DEPLOY_SECRETS_IN_ENV the keys still come from Infisical", () => {
  const { rc, out, calls } = deploy(["staging", "all"], "", {
    GITHUB_ACTIONS: "",
    DEPLOY_SECRETS_IN_ENV: "",
  });
  assert.match(calls, /infisical run --silent --env=staging --path=\/ci --/);
  // The stub Infisical injects nothing, so the Cloudflare token is missing and nothing is built.
  assert.equal(rc, 1, out);
  assert.match(out, /CLOUDFLARE_API_TOKEN missing in Infisical staging:\/ci/);
  assert.doesNotMatch(calls, /build/);
});
