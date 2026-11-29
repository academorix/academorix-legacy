// node --test tools/box/academorix-deploy-frontends.test.mjs  (ACA-2864; Linux, like the deploy tool: needs flock and GNU stat)
//
// Runs the box frontends wrapper against a throwaway hub, state folder and settings folder (the wrapper's box
// constants are rewritten), with pnpm, node, curl and infisical replaced by stubs that only log: nothing is built,
// uploaded or fetched, no Cloudflare call is made, and every key is an obviously fake value. Proves the wrapper
// is the thin layer the deploy tool needs: it checks the sha out of the hub, calls tools/scripts/deploy-frontends.sh,
// prints the log lines Lukas's 29 Nov staging launch shows, takes the deploy tool's lock, reads the settings files
// without executing them, starts from an empty environment, and keeps production's Oversight and edge off.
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

const here = dirname(fileURLToPath(import.meta.url));
const WRAPPER_SRC = join(here, "academorix-deploy-frontends");
const DEPLOY_SCRIPT = join(here, "..", "scripts", "deploy-frontends.sh");

const FAKE_TOKEN = "fake-cloudflare-token-for-tests";
const FAKE_SEED_KEY = "fake-seed-key-for-tests";
const FAKE_DSN = "fake-sentry-dsn-for-tests";
const ACCOUNT = "0123456789abcdef0123456789abcdef";

let tmp;
let wrapper;
let paths;
let sha1;
let sha2;

const gitEnv = {
  ...process.env,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};
function git(cwd, ...args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", env: gitEnv });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

// A stub logs "<cwd basename> <name> <args>" and, beside it, which environment it was started with (names and
// "set", never a value). It fails (rc 1) when that line matches the pattern in fail.txt.
const stub = (calls, failFile) => `#!/usr/bin/env bash
line="$(basename "$PWD") $(basename "$0") $*"
printf '%s\\n' "$line" >> ${calls}
printf '%s token=%s ga=%s dsie=%s sentry=%s\\n' "$(basename "$0")" "\${CLOUDFLARE_API_TOKEN:+set}" "\${GITHUB_ACTIONS:-unset}" "\${DEPLOY_SECRETS_IN_ENV:-unset}" "\${VITE_SENTRY_DSN:+set}" >> ${calls}.env
pat="$(cat ${failFile} 2>/dev/null || true)"
if [ -n "$pat" ] && printf '%s' "$line" | grep -Eq -- "$pat"; then
  echo "stub: failing on purpose: $line" >&2
  exit 1
fi
exit 0
`;

before(() => {
  tmp = mkdtempSync(join(tmpdir(), "deploy-frontends-wrapper-"));
  paths = {
    state: join(tmp, "state"),
    hub: join(tmp, "hub.git"),
    src: join(tmp, "src"),
    bin: join(tmp, "bin"),
    settings: join(tmp, "settings"),
    home: join(tmp, "home"),
    calls: join(tmp, "calls.log"),
    fail: join(tmp, "fail.txt"),
  };
  for (const d of [paths.state, paths.bin, paths.settings, paths.home, paths.src])
    mkdirSync(d, { recursive: true });

  // The fixture repo the hub serves: the real deploy-frontends.sh, the apps it names, and a seed-env.sh stub.
  const repo = paths.src;
  mkdirSync(join(repo, "tools/scripts"), { recursive: true });
  copyFileSync(DEPLOY_SCRIPT, join(repo, "tools/scripts/deploy-frontends.sh"));
  writeFileSync(
    join(repo, "tools/scripts/seed-env.sh"),
    `#!/usr/bin/env bash\nprintf 'seed-env.sh %s seedkey=%s url=%s\\n' "$*" "\${SEED_KEY:+set}" "\${SEED_API_URL:-none}" >> ${paths.calls}\n`,
  );
  for (const app of ["console", "operator", "oversight", "web", "docs", "sites"]) {
    mkdirSync(join(repo, "apps", app), { recursive: true });
    writeFileSync(join(repo, "apps", app, "wrangler.jsonc"), "{}\n");
  }
  for (const app of ["web", "docs", "sites"])
    writeFileSync(join(repo, "apps", app, "next-env.d.ts"), "// type reference\n");
  mkdirSync(join(repo, "apps/edge"), { recursive: true });
  writeFileSync(
    join(repo, "apps/edge/wrangler.jsonc"),
    `{\n  "name": "academorix-edge",\n  "account_id": "${ACCOUNT}", // an id, not a secret\n}\n`,
  );
  mkdirSync(join(repo, "apps/web/public/i18n"), { recursive: true });
  writeFileSync(join(repo, "apps/web/public/i18n/en.json"), "{}\n");
  git(repo, "init", "--quiet");
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "--no-gpg-sign", "-m", "fixture one");
  sha1 = git(repo, "rev-parse", "HEAD");
  writeFileSync(join(repo, "apps/web/public/i18n/en.json"), '{"second": true}\n');
  git(repo, "commit", "--quiet", "--no-gpg-sign", "-am", "fixture two");
  sha2 = git(repo, "rev-parse", "HEAD");
  git(tmp, "init", "--quiet", "--bare", paths.hub);
  git(repo, "push", "--quiet", paths.hub, "HEAD:refs/heads/launch/test");

  for (const name of ["pnpm", "node", "curl", "infisical"]) {
    writeFileSync(join(paths.bin, name), stub(paths.calls, paths.fail));
    chmodSync(join(paths.bin, name), 0o755);
  }

  // The wrapper under test: only its box constants change.
  const src = readFileSync(WRAPPER_SRC, "utf8");
  const block = /# --- box constants[^\n]*\n[\s\S]*?# --- end of box constants ---\n/;
  assert.match(src, block, "the wrapper keeps its box constants block");
  const rewritten = src.replace(
    block,
    [
      `STATE=${paths.state}`,
      `HUB=${paths.hub}`,
      `BIN=${paths.bin}`,
      `SETTINGS=${paths.settings}`,
      `DEPLOY_HOME=${paths.home}`,
      "",
    ].join("\n"),
  );
  assert.notEqual(rewritten, src);
  wrapper = join(tmp, "academorix-deploy-frontends");
  writeFileSync(wrapper, rewritten);
  chmodSync(wrapper, 0o755);
  writeFileSync(join(paths.state, ".lock"), "");
});

after(() => rmSync(tmp, { recursive: true, force: true }));

function settings({
  secrets = `CLOUDFLARE_API_TOKEN=${FAKE_TOKEN}\n`,
  mode = 0o400,
  publicKeys,
} = {}) {
  for (const f of ["frontends-staging.env", "frontends-prod.env", "public-build-staging.env"])
    rmSync(join(paths.settings, f), { force: true });
  if (secrets !== null) {
    for (const env of ["staging", "prod"]) {
      const f = join(paths.settings, `frontends-${env}.env`);
      writeFileSync(f, secrets);
      chmodSync(f, mode);
    }
  }
  if (publicKeys !== undefined) {
    const f = join(paths.settings, "public-build-staging.env");
    writeFileSync(f, publicKeys);
    chmodSync(f, 0o444);
  }
}

// Runs the wrapper the way academorix-deploy does: its lock open and held on fd 9, FE_ENV set, the caller's
// environment whatever it was (the wrapper must not care).
function run({
  env = "staging",
  sha = sha1,
  target = "all",
  dry = false,
  lock = "inherited",
  fail = "",
  callerEnv = {},
} = {}) {
  writeFileSync(paths.calls, "");
  writeFileSync(`${paths.calls}.env`, "");
  writeFileSync(paths.fail, fail);
  writeFileSync(join(paths.state, "staging.log"), "");
  const args = [sha, target, ...(dry ? ["--dry-run"] : [])];
  const opening =
    lock === "inherited"
      ? 'exec 9>"$LOCKFILE"; flock -n 9; '
      : lock === "held-elsewhere"
        ? 'flock -x "$LOCKFILE" sleep 1 & sleep 0.3; exec 9>"$LOCKFILE"; '
        : "";
  // Another holder of the lock is a background process: wait for it, so the next run finds the lock free.
  const start =
    lock === "held-elsewhere"
      ? 'FE_ENV="$FEENV" bash "$WRAPPER" "$@"; rc=$?; wait; exit $rc'
      : 'exec /usr/bin/env FE_ENV="$FEENV" bash "$WRAPPER" "$@"';
  const r = spawnSync("bash", ["-c", `${opening}${start}`, "x", ...args], {
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      LOCKFILE: join(paths.state, ".lock"),
      FEENV: env,
      WRAPPER: wrapper,
      ...callerEnv,
    },
  });
  const log = readFileSync(join(paths.state, "staging.log"), "utf8");
  const lines = log
    .split("\n")
    .map((l) => /^\d{4}-\d\d-\d\dT[\d:]+Z \S+ (frontends.*)$/.exec(l))
    .filter(Boolean)
    .map((m) => m[1]);
  return {
    rc: r.status,
    out: r.stdout + r.stderr,
    log,
    lines,
    calls: readFileSync(paths.calls, "utf8"),
    callEnv: readFileSync(`${paths.calls}.env`, "utf8"),
  };
}

// The plan a dry run printed: one list of deploy-frontends.sh steps per invocation, in order.
function plans(lines) {
  const groups = [];
  for (const line of lines) {
    const head = /DRY-RUN deploy-frontends \w+ (\w+)$/.exec(line);
    if (head) {
      groups.push({ target: head[1], steps: [] });
      continue;
    }
    const step = /DRY-RUN {3}plan: (.+)$/.exec(line);
    if (!step || !groups.length) continue;
    if (/^(\w+ on \w+ from [0-9a-f]+ \(nothing runs\)|end \()/.test(step[1])) continue;
    groups[groups.length - 1].steps.push(step[1]);
  }
  return groups;
}

const SHA = () => sha1;
const PLAN_ALL = [
  {
    target: "all",
    steps: [
      "console",
      "operator",
      "oversight",
      "landing (target web)",
      "help centre (target docs)",
      "host routes",
    ],
  },
  { target: "sites", steps: ["sites", "host routes", "sites routes"] },
];

// --- the dry run --------------------------------------------------------------------------------------------------

test("dry run, staging all: the plan lists every step in order and runs nothing, reads no key", () => {
  settings({ secrets: null });
  const r = run({ target: "all", dry: true });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(plans(r.lines), PLAN_ALL);
  assert.equal(r.calls, "", "no install, no build, no deploy, no key lookup");
  assert.equal(r.callEnv, "");
  assert.ok(
    r.lines.some((l) => l.includes(`DRY-RUN settings file frontends-staging.env: absent`)),
    r.out,
  );
  assert.ok(
    r.lines.some((l) => /DRY-RUN: would check out [0-9a-f]{40}, install all and run/.test(l)),
    r.out,
  );
  assert.equal(
    r.lines[0],
    `frontends[staging] plan ${SHA()} target=all secrets=files (UNTESTED LAUNCH, staging)`,
  );
});

test("dry run, staging everything: web, console, docs, sites, operator, oversight, the edge and its route step", () => {
  settings();
  const r = run({ target: "everything", dry: true });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(plans(r.lines), [
    ...PLAN_ALL,
    { target: "edge", steps: ["edge", "edge route step"] },
  ]);
  const flat = plans(r.lines).flatMap((g) => g.steps);
  for (const target of [
    "console",
    "landing (target web)",
    "help centre (target docs)",
    "sites",
    "operator",
    "oversight",
    "edge",
    "edge route step",
  ])
    assert.ok(flat.includes(target), `${target} is in the plan:\n${flat.join("\n")}`);
  // Oversight is deployed before the edge: the edge's bindings check needs its Worker.
  assert.ok(flat.indexOf("oversight") < flat.indexOf("edge"));
  assert.ok(flat.indexOf("edge") < flat.indexOf("edge route step"));
  assert.ok(
    r.lines.some((l) => l.includes("DRY-RUN settings file frontends-staging.env: present")),
    r.out,
  );
  assert.equal(r.calls, "");
});

test("dry run, staging oversight, sites and edge: each lists its own steps", () => {
  settings();
  const only = (target) => plans(run({ target, dry: true }).lines);
  assert.deepEqual(only("oversight"), [
    { target: "oversight", steps: ["oversight", "host routes"] },
  ]);
  assert.deepEqual(only("sites"), [
    { target: "sites", steps: ["sites", "host routes", "sites routes"] },
  ]);
  assert.deepEqual(only("edge"), [{ target: "edge", steps: ["edge", "edge route step"] }]);
});

test("dry run, production: all and sites list no oversight and no edge route step; the rest are refused", () => {
  settings();
  for (const target of ["all", "sites"]) {
    const r = run({ env: "prod", target, dry: true });
    assert.equal(r.rc, 0, r.out);
    const flat = plans(r.lines).flatMap((g) => g.steps);
    assert.ok(flat.length > 0);
    assert.doesNotMatch(flat.join("\n"), /oversight|edge/);
    assert.equal(
      r.lines[0],
      `frontends[prod] plan ${SHA()} target=${target} secrets=files (PRODUCTION UNTESTED LAUNCH, rollback fc4ede79)`,
    );
    assert.equal(r.calls, "");
  }
  for (const target of ["oversight", "edge", "everything", "seed", "seed-review"]) {
    const r = run({ env: "prod", target, dry: true });
    assert.equal(r.rc, 1, `${target}: ${r.out}`);
    assert.ok(
      r.lines.some((l) => l.startsWith("frontends[prod] REFUSED")),
      r.out,
    );
    assert.equal(plans(r.lines).length, 0);
    assert.equal(r.calls, "");
  }
});

test("the checkout follows the sha asked for, in both directions", () => {
  settings();
  const head = () => git(join(paths.state, "wt-frontends"), "rev-parse", "HEAD");
  assert.equal(run({ sha: sha2, target: "sites", dry: true }).rc, 0);
  assert.equal(head(), sha2);
  assert.equal(
    readFileSync(join(paths.state, "wt-frontends/apps/web/public/i18n/en.json"), "utf8"),
    '{"second": true}\n',
  );
  assert.equal(run({ sha: sha1, target: "sites", dry: true }).rc, 0);
  assert.equal(head(), sha1);
  assert.equal(
    readFileSync(join(paths.state, "wt-frontends/apps/web/public/i18n/en.json"), "utf8"),
    "{}\n",
  );
  assert.equal(
    git(join(paths.state, "wt-frontends"), "status", "--porcelain", "--untracked-files=no"),
    "",
  );
});

// --- a real run: the log lines of Lukas's 29 Nov staging launch ------------------------------------------------------

test("staging edge: the log lines match the 29 Nov launch log, and the edge steps run through deploy-frontends.sh", () => {
  settings();
  const r = run({ target: "edge" });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(r.lines, [
    `frontends[staging] plan ${sha1} target=edge secrets=files (UNTESTED LAUNCH, staging)`,
    "frontends[staging] note: public-build-staging.env absent: building without the optional public keys (Sentry, Google sign-in, analytics)",
    "frontends[staging] install all",
    "frontends[staging] edge wrangler deploy (staging)",
    "frontends[staging] edge rc=0",
    `frontends[staging] end ${sha1} rc=0`,
  ]);
  // The edge target of deploy-frontends.sh: bindings check, deploy, route check-only, then the real route run.
  const order = [
    /^wt-frontends pnpm install --frozen-lockfile$/m,
    /^wt-frontends node tools\/scripts\/cf-edge-bindings\.mjs staging$/m,
    /^edge pnpm exec wrangler deploy --env staging$/m,
    /^wt-frontends node tools\/scripts\/cf-edge-routes\.mjs staging --check-only$/m,
    /^wt-frontends node tools\/scripts\/cf-edge-routes\.mjs staging$/m,
  ].map((re) => r.calls.search(re));
  assert.ok(
    order.every((i) => i >= 0),
    r.calls,
  );
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
    r.calls,
  );
  assert.doesNotMatch(r.calls, /infisical|cf-host-routes/);
  assert.doesNotMatch(r.out + r.log, new RegExp(FAKE_TOKEN));
});

test("staging everything: all, sites, then the edge; Oversight is deployed before it", () => {
  settings({
    publicKeys: `VITE_SENTRY_DSN=${FAKE_DSN}\n# a comment\n\nNEXT_PUBLIC_GA_ID="G-FAKE"\n`,
  });
  const r = run({ target: "everything" });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(r.lines, [
    `frontends[staging] plan ${sha1} target=everything secrets=files (UNTESTED LAUNCH, staging)`,
    "frontends[staging] install all",
    "frontends[staging] deploy-frontends staging all",
    "frontends[staging] all rc=0",
    "frontends[staging] deploy-frontends staging sites",
    "frontends[staging] sites rc=0",
    "frontends[staging] edge wrangler deploy (staging)",
    "frontends[staging] edge rc=0",
    `frontends[staging] end ${sha1} rc=0`,
  ]);
  const at = (re) => r.calls.search(re);
  assert.ok(at(/^oversight pnpm exec wrangler deploy --env staging /m) >= 0, r.calls);
  assert.ok(
    at(/^oversight pnpm exec wrangler deploy/m) < at(/^edge pnpm exec wrangler deploy/m),
    r.calls,
  );
  assert.ok(at(/^sites pnpm exec opennextjs-cloudflare deploy --env staging$/m) >= 0, r.calls);
  assert.match(r.calls, /cf-host-routes\.mjs academorix\.com/);
  // The optional public keys reached the build; the secret did not reach the install.
  const env = r.callEnv.split("\n").filter(Boolean);
  assert.ok(
    env.some((l) => l.includes("sentry=set")),
    r.callEnv,
  );
  assert.match(env[0], /^pnpm token= /, "the install runs with no key in its environment");
  assert.ok(
    env.slice(1).every((l) => l.includes("token=set")),
    r.callEnv,
  );
});

test("production all: no oversight, no edge, no route step", () => {
  settings();
  const r = run({ env: "prod", target: "all" });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(r.lines, [
    `frontends[prod] plan ${sha1} target=all secrets=files (PRODUCTION UNTESTED LAUNCH, rollback fc4ede79)`,
    "frontends[prod] note: public-build-prod.env absent: building without the optional public keys (Sentry, Google sign-in, analytics)",
    "frontends[prod] install all",
    "frontends[prod] deploy-frontends prod all",
    "frontends[prod] all rc=0",
    "frontends[prod] deploy-frontends prod sites",
    "frontends[prod] sites rc=0",
    `frontends[prod] end ${sha1} rc=0`,
  ]);
  assert.doesNotMatch(r.calls, /oversight|cf-edge|^edge /m);
  // No typed-commit prompt: the deploy tool's gates are the approval.
  assert.doesNotMatch(r.out, /Type the commit|aborted/);
});

test("the caller's environment changes nothing: the run starts empty and takes its keys from the settings file", () => {
  settings();
  const r = run({
    target: "oversight",
    callerEnv: {
      GITHUB_ACTIONS: "1",
      GIT_DIR: join(tmp, "nowhere"),
      NODE_OPTIONS: "--require=/nonexistent/hook.js",
      npm_config_registry: "https://registry.example.invalid/",
      CLOUDFLARE_API_TOKEN: "fake-token-from-the-caller",
    },
  });
  assert.equal(r.rc, 0, r.out);
  const deploys = r.callEnv
    .split("\n")
    .filter((l) => l.startsWith("pnpm ") && !l.startsWith("pnpm token= "));
  assert.ok(deploys.length > 0, r.callEnv);
  for (const l of deploys) assert.match(l, /ga=unset dsie=1/, l);
  assert.doesNotMatch(r.calls, /infisical/);
  assert.doesNotMatch(r.out + r.log, /fake-token-from-the-caller|fake-cloudflare-token/);
});

test("a step that fails does not hold back the next one; the wrapper ends with its rc", () => {
  settings();
  const r = run({ target: "all", fail: "@academorix/web build:cf$" });
  assert.equal(r.rc, 1, r.out);
  assert.deepEqual(r.lines.slice(-5), [
    "frontends[staging] deploy-frontends staging all",
    "frontends[staging] all rc=1",
    "frontends[staging] deploy-frontends staging sites",
    "frontends[staging] sites rc=0",
    `frontends[staging] end ${sha1} rc=1`,
  ]);
  assert.match(r.calls, /^sites pnpm exec opennextjs-cloudflare deploy --env staging$/m);
});

test("a failed install stops before any deploy and says so", () => {
  settings();
  const r = run({ target: "everything", fail: "pnpm install" });
  assert.equal(r.rc, 1, r.out);
  assert.deepEqual(r.lines.slice(-3), [
    "frontends[staging] install all",
    `frontends[staging] install FAILED rc=1 (see ${join(paths.state, "fe-install.log")})`,
    `frontends[staging] end ${sha1} rc=1`,
  ]);
  assert.doesNotMatch(r.calls, /wrangler|opennextjs|cf-edge/);
  assert.ok(existsSync(join(paths.state, "fe-install.log")));
});

test("the step output goes to fe-deploy.log as well as the deploy log", () => {
  settings();
  const r = run({ target: "oversight" });
  assert.equal(r.rc, 0, r.out);
  const fe = readFileSync(join(paths.state, "fe-deploy.log"), "utf8");
  assert.match(fe, /== oversight: ok/);
  assert.match(r.log, /== oversight: ok/);
});

test("seed, staging only: no install, the key and the address come from the settings file", () => {
  settings({ secrets: `SEED_KEY=${FAKE_SEED_KEY}\nSEED_API_URL=https://seed.example.invalid\n` });
  const r = run({ target: "seed" });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(r.lines, [
    `frontends[staging] plan ${sha1} target=seed secrets=files (UNTESTED LAUNCH, staging)`,
    "frontends[staging] seed-env.sh staging (POST /ops/seed-demo, key on stdin only)",
    "frontends[staging] seed end rc=0",
  ]);
  assert.match(
    r.calls,
    /^seed-env\.sh staging-gcp seedkey=set url=https:\/\/seed\.example\.invalid$/m,
  );
  assert.doesNotMatch(r.calls, /pnpm/);
  assert.doesNotMatch(r.out + r.log, new RegExp(FAKE_SEED_KEY));
});

// --- refusals: nothing runs, rc 1 -----------------------------------------------------------------------------------

function refused(opts, pattern) {
  const r = run(opts);
  assert.equal(r.rc, 1, r.out);
  assert.match(r.lines.at(-1), pattern, r.out);
  assert.match(r.lines.at(-1), /REFUSED/);
  assert.equal(r.calls, "", "nothing ran");
  return r;
}

test("refused: not started by the deploy tool, another deploy running, a bad sha or environment or target", () => {
  settings();
  refused({ lock: "none", target: "all" }, /not started by academorix-deploy/);
  refused({ lock: "held-elsewhere", target: "all" }, /another deploy is running/);
  refused({ sha: "abc123" }, /need the full 40-hex SHA/);
  refused({ sha: "0".repeat(40), dry: true }, /is not in the hub/);
  refused({ target: "nope" }, /unknown target 'nope'/);
  refused({ env: "dev" }, /FE_ENV must be staging or prod/);
  refused({ target: "seed-review" }, /seed-review is production only \(staging uses 'seed'\)/);
  refused({ env: "prod", target: "seed" }, /seed on production/);
  refused({ env: "prod", target: "oversight" }, /oversight is staging only/);
  refused({ env: "prod", target: "edge" }, /not deployed from here on production/);
  refused({ env: "prod", target: "everything" }, /not deployed from here on production/);
});

test("refused: a settings file that is missing, open to other users, malformed, reserved or without the token", () => {
  settings({ secrets: null });
  refused({ target: "edge" }, /frontends-staging\.env is missing or unreadable/);
  settings({ mode: 0o644 });
  refused({ target: "edge" }, /accessible to other users \(mode 644\)/);
  settings({ secrets: `CLOUDFLARE_API_TOKEN=${FAKE_TOKEN}\nnot a setting line\n` });
  const bad = refused({ target: "edge" }, /line 2 is not NAME=value/);
  assert.doesNotMatch(bad.out + bad.log, new RegExp(FAKE_TOKEN));
  for (const name of [
    "PATH",
    "NODE_OPTIONS",
    "GIT_DIR",
    "GITHUB_ACTIONS",
    "LD_PRELOAD",
    "INFISICAL_TOKEN",
    "BASH_ENV",
  ]) {
    settings({ secrets: `CLOUDFLARE_API_TOKEN=${FAKE_TOKEN}\n${name}=fake-value\n` });
    refused({ target: "edge" }, new RegExp(`line 2: ${name} may not be set from a settings file`));
  }
  settings({ secrets: "CF_ACCESS_AUD=fake-aud\n" });
  refused({ target: "edge" }, /has no CLOUDFLARE_API_TOKEN/);
  settings({
    secrets: "CLOUDFLARE_API_TOKEN=fake-token-for-tests\n",
    publicKeys: "CLOUDFLARE_API_TOKEN=fake-token-for-tests\n",
  });
  refused({ target: "edge" }, /line 1: CLOUDFLARE_API_TOKEN is not a public build key/);
  settings({
    secrets: "CLOUDFLARE_API_TOKEN=fake-token-for-tests\n",
    publicKeys: `VITE_X=$(touch ${join(tmp, "executed")})\n`,
  });
  const parsed = run({ target: "edge" });
  assert.equal(parsed.rc, 0, "a public value is data: it is parsed, never executed");
  assert.ok(!existsSync(join(tmp, "executed")), "nothing was executed");
  settings({ secrets: "SEED_KEY=fake-seed-key-for-tests\n" });
  refused({ target: "seed" }, /has no SEED_KEY \/ SEED_API_URL/);
});

test("the wrapper never calls Infisical, wrangler or Cloudflare itself: its only commands are git, pnpm install, deploy-frontends.sh and seed-env.sh", () => {
  const src = readFileSync(WRAPPER_SRC, "utf8");
  const code = src
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("#"))
    .join("\n");
  assert.doesNotMatch(code, /infisical |curl|api\.cloudflare|cf-edge-routes/);
  assert.match(code, /pnpm install --frozen-lockfile/);
  assert.match(code, /bash tools\/scripts\/deploy-frontends\.sh/);
});
