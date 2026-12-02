// node --test packages/academorix/cli/__tests__/box/academorix-deploy-frontends.test.mjs  (ACA-2864; Linux, like the deploy tool: needs flock and GNU stat)
//
// Runs the box frontends wrapper against a throwaway hub, state folder and box identity (the wrapper's box constants
// are rewritten), with pnpm, node and curl replaced by stubs that only log, and infisical replaced by a FAKE CLI that
// answers from fixture files: no network, no Infisical call, nothing built, uploaded or fetched, no Cloudflare call,
// and every key is an obviously fake value. Proves the r2 rulings (CTO, 29 Nov):
//   - no secret file on the box: the keys come from Infisical <env>:/box/deploy through the box deploy identity only,
//     never from the caller, and a missing required name refuses the run, naming it;
//   - no value reaches a log, a command line or a file; only the names the target takes reach the steps;
//   - prod edge is a deploy with zero route commands; prod everything is refused; staging edge keeps check-only plus
//     routes; staging all never carries the edge;
// and that the wrapper is still the thin layer the deploy tool needs (checkout, lock, empty environment, log lines).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const WRAPPER_SRC = join(here, "../../src/core/scripts/box/academorix-deploy-frontends");
const DEPLOY_SCRIPT = join(
  here,
  "..",
  "..",
  "src",
  "core",
  "scripts",
  "deploy",
  "deploy-frontends.sh",
);

// Fake values only. The identity's, the access token the fake login hands out, and the folder's.
const FAKE_CLIENT_ID = "fake-box-client-id-for-tests";
const FAKE_CLIENT_SECRET = "fake-box-client-secret-for-tests";
const FAKE_PROJECT = "fake-box-project-id";
const FAKE_ACCESS_TOKEN = "fake-infisical-access-token-for-tests";
const FAKE_TOKEN = "fake-cloudflare-token-for-tests";
const FAKE_SEED_KEY = "fake-seed-key-for-tests";
const FAKE_DSN = "fake-sentry-dsn-for-tests";
const FAKE_AUD = "fake-access-aud-for-tests";
const FAKE_ENCORE_SECRET = "fake-encore-client-secret-for-tests";
const FAKE_ENCORE_ID = "fake-encore-client-id-for-tests";
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const VALUES = [
  FAKE_CLIENT_ID,
  FAKE_CLIENT_SECRET,
  FAKE_ACCESS_TOKEN,
  FAKE_TOKEN,
  FAKE_SEED_KEY,
  FAKE_DSN,
  FAKE_AUD,
  FAKE_ENCORE_SECRET,
  FAKE_ENCORE_ID,
];
const DEFAULT_DOMAIN = "https://eu.infisical.com/api";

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

// A stub logs "<cwd basename> <name> <args>" and, beside it, which environment it was started with (names and "set",
// never a value). It fails (rc 1) when that line matches the pattern in fail.txt.
const stub = (calls, failFile) => `#!/usr/bin/env bash
line="$(basename "$PWD") $(basename "$0") $*"
printf '%s\\n' "$line" >> ${calls}
printf '%s token=%s ga=%s dsie=%s sentry=%s gaid=%s posthog=%s aud=%s account=%s seed=%s encore=%s inftoken=%s idsecret=%s crm=%s vitex=%s ldp=%s nodeopt=%s path=%s\\n' \\
  "$(basename "$0")" "\${CLOUDFLARE_API_TOKEN:+set}" "\${GITHUB_ACTIONS:-unset}" "\${DEPLOY_SECRETS_IN_ENV:-unset}" \\
  "\${VITE_SENTRY_DSN:+set}" "\${NEXT_PUBLIC_GA_ID:+set}" "\${VITE_POSTHOG_KEY:+set}" "\${CF_ACCESS_AUD:+set}" \\
  "\${CLOUDFLARE_ACCOUNT_ID:+set}" "\${SEED_KEY:+set}" "\${ENCORE_CLIENT_SECRET:+set}\${ENCORE_CLIENT_ID:+set}" \\
  "\${INFISICAL_TOKEN:+set}" "\${INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET:+set}" "\${CRM_HANDOFF:+set}" \\
  "\${VITE_FEATURE_FAKE:+set}" "\${LD_PRELOAD:+set}" "\${NODE_OPTIONS:+set}" "$PATH" >> ${calls}.env
pat="$(cat ${failFile} 2>/dev/null || true)"
if [ -n "$pat" ] && printf '%s' "$line" | grep -Eq -- "$pat"; then
  echo "stub: failing on purpose: $line" >&2
  exit 1
fi
exit 0
`;

// The fake infisical CLI. login: hands out FAKE_ACCESS_TOKEN only for the box identity's own client id and secret,
// taken from its environment. export: answers the fixture folder vault/<env>.env (the CLI's dotenv format) only for
// that token. It logs its argv (to prove no value is on a command line) and which names its environment held.
// infisical-fail.txt: login | empty-token | export makes that step fail the way the real CLI does.
const fakeInfisical = ({ calls, vault, failFile }) => `#!/usr/bin/env bash
printf '%s\\n' "$(basename "$PWD") infisical $*" >> ${calls}
printf 'infisical %s id=%s secret=%s token=%s telemetry=%s\\n' "$1" "\${INFISICAL_UNIVERSAL_AUTH_CLIENT_ID:+set}" \\
  "\${INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET:+set}" "\${INFISICAL_TOKEN:+set}" "\${INFISICAL_DISABLE_TELEMETRY:-unset}" >> ${calls}.env
fail="$(cat ${failFile} 2>/dev/null || true)"
case "$1" in
  login)
    if [ "$fail" = login ]; then echo "error: universal auth refused: invalid client credentials (fake)" >&2; exit 1; fi
    if [ "\${INFISICAL_UNIVERSAL_AUTH_CLIENT_ID:-}" != "${FAKE_CLIENT_ID}" ] || [ "\${INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET:-}" != "${FAKE_CLIENT_SECRET}" ]; then
      echo "error: unknown identity (fake)" >&2; exit 1
    fi
    if [ "$fail" = empty-token ]; then exit 0; fi
    printf '%s\\n' "${FAKE_ACCESS_TOKEN}" ;;
  export)
    if [ "$fail" = export ]; then echo "error: 403 the identity may not read this folder (fake)" >&2; exit 1; fi
    if [ "\${INFISICAL_TOKEN:-}" != "${FAKE_ACCESS_TOKEN}" ]; then echo "error: unauthorized (fake)" >&2; exit 1; fi
    env=""
    for a in "$@"; do case "$a" in --env=*) env="\${a#--env=}" ;; esac; done
    if [ -f "${vault}/$env.env" ]; then cat "${vault}/$env.env"; fi ;;
  *) echo "fake infisical: unexpected command $1" >&2; exit 3 ;;
esac
`;

before(() => {
  tmp = mkdtempSync(join(tmpdir(), "deploy-frontends-wrapper-"));
  paths = {
    state: join(tmp, "state"),
    hub: join(tmp, "hub.git"),
    src: join(tmp, "src"),
    bin: join(tmp, "bin"),
    identityDir: join(tmp, "identity"),
    identity: join(tmp, "identity", "infisical.env"),
    vault: join(tmp, "vault"),
    home: join(tmp, "home"),
    calls: join(tmp, "calls.log"),
    fail: join(tmp, "fail.txt"),
    infisicalFail: join(tmp, "infisical-fail.txt"),
    marker: join(tmp, "marker-bash-env-ran"),
  };
  for (const d of [paths.state, paths.bin, paths.identityDir, paths.vault, paths.home, paths.src])
    mkdirSync(d, { recursive: true });

  // The fixture repo the hub serves: the real deploy-frontends.sh, the apps it names, and a seed-env.sh stub.
  const repo = paths.src;
  mkdirSync(join(repo, "packages/academorix/cli/src/core/scripts/deploy"), { recursive: true });
  copyFileSync(
    DEPLOY_SCRIPT,
    join(repo, "packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh"),
  );
  writeFileSync(
    join(repo, "packages/academorix/cli/src/core/scripts/deploy/seed-env.sh"),
    `#!/usr/bin/env bash\nprintf 'seed-env.sh %s seedkey=%s url=%s token=%s encore=%s\\n' "$*" "\${SEED_KEY:+set}" "\${SEED_API_URL:-none}" "\${CLOUDFLARE_API_TOKEN:+set}" "\${ENCORE_CLIENT_SECRET:+set}" >> ${paths.calls}\n`,
  );
  // the apps deploy-frontends.sh names, at their Window B homes (console, operator, oversight, web, docs, sites)
  const APPS = {
    console: "apps/academorix/console",
    operator: "apps/academorix/ops",
    oversight: "apps/oversight/oversight",
    web: "apps/academorix/landing",
    docs: "apps/academorix/docs",
    sites: "apps/sites/sites",
  };
  for (const app of Object.values(APPS)) {
    mkdirSync(join(repo, app), { recursive: true });
    writeFileSync(join(repo, app, "wrangler.jsonc"), "{}\n");
  }
  for (const app of [APPS.web, APPS.docs, APPS.sites])
    writeFileSync(join(repo, app, "next-env.d.ts"), "// type reference\n");
  mkdirSync(join(repo, "workers/platform/edge"), { recursive: true });
  writeFileSync(
    join(repo, "workers/platform/edge/wrangler.jsonc"),
    `{\n  "name": "academorix-edge",\n  "account_id": "${ACCOUNT}", // an id, not a secret\n}\n`,
  );
  mkdirSync(join(repo, "apps/academorix/landing/public/i18n"), { recursive: true });
  writeFileSync(join(repo, "apps/academorix/landing/public/i18n/en.json"), "{}\n");
  git(repo, "init", "--quiet");
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "--no-gpg-sign", "-m", "fixture one");
  sha1 = git(repo, "rev-parse", "HEAD");
  writeFileSync(join(repo, "apps/academorix/landing/public/i18n/en.json"), '{"second": true}\n');
  git(repo, "commit", "--quiet", "--no-gpg-sign", "-am", "fixture two");
  sha2 = git(repo, "rev-parse", "HEAD");
  git(tmp, "init", "--quiet", "--bare", paths.hub);
  git(repo, "push", "--quiet", paths.hub, "HEAD:refs/heads/launch/test");

  for (const name of ["pnpm", "node", "curl"]) {
    writeFileSync(join(paths.bin, name), stub(paths.calls, paths.fail));
    chmodSync(join(paths.bin, name), 0o755);
  }
  writeFileSync(
    join(paths.bin, "infisical"),
    fakeInfisical({ calls: paths.calls, vault: paths.vault, failFile: paths.infisicalFail }),
  );
  chmodSync(join(paths.bin, "infisical"), 0o755);
  // What a vault BASH_ENV would run if the wrapper ever exported it: it leaves a marker.
  writeFileSync(join(paths.vault, "evil.sh"), `touch ${paths.marker}\n`);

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
      `IDENTITY=${paths.identity}`,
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

// The box deploy identity file (encore-login's), as the owner places it.
const IDENTITY_TEXT = [
  `INFISICAL_UNIVERSAL_AUTH_CLIENT_ID=${FAKE_CLIENT_ID}`,
  `INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET=${FAKE_CLIENT_SECRET}`,
  `INFISICAL_PROJECT_ID=${FAKE_PROJECT}`,
  "",
].join("\n");
function identity({ text = IDENTITY_TEXT, mode = 0o400 } = {}) {
  rmSync(paths.identity, { force: true });
  if (text === null) return;
  writeFileSync(paths.identity, text);
  chmodSync(paths.identity, mode);
}

// The folder <env>:/box/deploy, in the CLI's dotenv format. Besides the names the wrapper takes it holds encore-login's
// names, a server switch, an unlisted VITE_ name and names that would steer the shell, the loader, node, git or CI:
// none of them may reach a step.
const HOSTILE = [
  `ENCORE_CLIENT_ID='${FAKE_ENCORE_ID}'`,
  `ENCORE_CLIENT_SECRET='${FAKE_ENCORE_SECRET}'`,
  "CRM_HANDOFF='on'",
  "VITE_FEATURE_FAKE='on'",
  "PATH='/nonexistent-fake-path'",
  "LD_PRELOAD='/nonexistent/fake-preload.so'",
  "NODE_OPTIONS='--require=/nonexistent/fake-hook.js'",
  "GITHUB_ACTIONS='1'",
  "INFISICAL_TOKEN='fake-token-planted-in-the-folder'",
  "DEPLOY_SECRETS_IN_ENV='0'",
];
const STAGING_VAULT = [
  `CLOUDFLARE_API_TOKEN='${FAKE_TOKEN}'`,
  `CLOUDFLARE_ACCOUNT_ID='${ACCOUNT}'`,
  `CF_ACCESS_AUD='${FAKE_AUD}'`,
  `SEED_KEY='${FAKE_SEED_KEY}'`,
  "SEED_API_URL='https://seed.example.invalid'",
  `VITE_SENTRY_DSN='${FAKE_DSN}'`,
  "NEXT_PUBLIC_GA_ID='G-FAKE'",
  "VITE_POSTHOG_KEY='__unset__'",
  ...HOSTILE,
];
const PROD_VAULT = [`CLOUDFLARE_API_TOKEN='${FAKE_TOKEN}'`, ...HOSTILE];
function writeVault({ staging = STAGING_VAULT, prod = PROD_VAULT } = {}) {
  for (const [env, lines] of [
    ["staging", staging],
    ["prod", prod],
  ]) {
    const f = join(paths.vault, `${env}.env`);
    rmSync(f, { force: true });
    if (lines !== null) {
      const all = [...lines, `BASH_ENV='${join(paths.vault, "evil.sh")}'`];
      writeFileSync(f, `${all.join("\n")}\n`);
    }
  }
}
function setup(opts = {}) {
  identity(opts.identity);
  writeVault(opts.vault);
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
  infisicalFail = "",
  callerEnv = {},
} = {}) {
  writeFileSync(paths.calls, "");
  writeFileSync(`${paths.calls}.env`, "");
  writeFileSync(paths.fail, fail);
  writeFileSync(paths.infisicalFail, infisicalFail);
  writeFileSync(join(paths.state, "staging.log"), "");
  rmSync(paths.marker, { force: true });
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

// Every file under the throwaway folder except the fixtures that hold a value by design (the vault fixture, the
// identity file, the fake CLI) and the stubs' own argv record (checked on its own, by argvHoldsNoSecret): none may
// hold a value after a run.
function filesHoldingAValue() {
  const skip = new Set([paths.vault, paths.identityDir, paths.bin, paths.calls]);
  const found = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (skip.has(p)) continue;
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (st.isFile()) {
        const text = readFileSync(p, "latin1");
        for (const v of VALUES) if (text.includes(v)) found.push(`${p}: ${v}`);
      }
    }
  };
  walk(tmp);
  return found;
}
const noValueIn = (text, what, values = VALUES) => {
  for (const v of values) assert.ok(!text.includes(v), `${what} holds the value ${v}`);
};
// The argv of every command. CF_ACCESS_AUD is the one exception, and not the wrapper's: it is an Access application's
// AUD tag (an identifier every Access token carries, not a secret), which deploy-frontends.sh hands to wrangler as
// `--var CF_ACCESS_AUD:…` exactly as frontends.yml does. Every secret stays off every command line.
const argvHoldsNoSecret = (calls, what) =>
  noValueIn(
    calls,
    what,
    VALUES.filter((v) => v !== FAKE_AUD),
  );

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
const STAGING_KEYS =
  "frontends[staging] keys from Infisical staging:/box/deploy (box deploy identity; names only): CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID CF_ACCESS_AUD VITE_SENTRY_DSN NEXT_PUBLIC_GA_ID";
const PROD_KEYS =
  "frontends[prod] keys from Infisical prod:/box/deploy (box deploy identity; names only): CLOUDFLARE_API_TOKEN";
const PROD_NOTE =
  "frontends[prod] note: no public build keys in Infisical prod:/box/deploy: building without the optional public keys (Sentry, Google sign-in, analytics)";

// --- the dry run --------------------------------------------------------------------------------------------------

test("dry run, staging all: the plan lists every step in order, never the edge, and calls no Infisical", () => {
  setup();
  const r = run({ target: "all", dry: true });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(plans(r.lines), PLAN_ALL);
  assert.doesNotMatch(
    plans(r.lines)
      .flatMap((g) => g.steps)
      .join("\n"),
    /edge/,
  );
  assert.equal(r.calls, "", "no Infisical call, no install, no build, no deploy");
  assert.equal(r.callEnv, "");
  assert.ok(
    r.lines.includes("frontends[staging] DRY-RUN box deploy identity infisical.env: present"),
    r.out,
  );
  assert.ok(
    r.lines.some((l) => /DRY-RUN: would check out [0-9a-f]{40}, install all and run/.test(l)),
    r.out,
  );
  assert.equal(
    r.lines[0],
    `frontends[staging] plan ${SHA()} target=all secrets=infisical (UNTESTED LAUNCH, staging)`,
  );
});

test("dry run without the identity: says so, still reads nothing and exits 0", () => {
  setup({ identity: { text: null } });
  const r = run({ target: "sites", dry: true });
  assert.equal(r.rc, 0, r.out);
  assert.ok(
    r.lines.includes(
      "frontends[staging] DRY-RUN box deploy identity infisical.env: absent (a real run is refused)",
    ),
    r.out,
  );
  assert.equal(r.calls, "");
});

test("dry run, staging everything: web, console, docs, sites, operator, oversight, the edge and its route step", () => {
  setup();
  const r = run({ target: "everything", dry: true });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(plans(r.lines), [
    ...PLAN_ALL,
    { target: "edge", steps: ["edge", "edge route step"] },
  ]);
  const flat = plans(r.lines).flatMap((g) => g.steps);
  // Oversight is deployed before the edge: the edge's bindings check needs its Worker.
  assert.ok(flat.indexOf("oversight") < flat.indexOf("edge"));
  assert.ok(flat.indexOf("edge") < flat.indexOf("edge route step"));
  assert.equal(r.calls, "");
});

test("dry run, staging oversight, sites and edge: each lists its own steps", () => {
  setup();
  const only = (target) => plans(run({ target, dry: true }).lines);
  assert.deepEqual(only("oversight"), [
    { target: "oversight", steps: ["oversight", "host routes"] },
  ]);
  assert.deepEqual(only("sites"), [
    { target: "sites", steps: ["sites", "host routes", "sites routes"] },
  ]);
  assert.deepEqual(only("edge"), [{ target: "edge", steps: ["edge", "edge route step"] }]);
});

test("dry run, production: all and sites list no oversight and no edge; edge lists the deploy alone; the rest are refused", () => {
  setup();
  for (const target of ["all", "sites"]) {
    const r = run({ env: "prod", target, dry: true });
    assert.equal(r.rc, 0, r.out);
    const flat = plans(r.lines).flatMap((g) => g.steps);
    assert.ok(flat.length > 0);
    assert.doesNotMatch(flat.join("\n"), /oversight|edge/);
    assert.equal(
      r.lines[0],
      `frontends[prod] plan ${SHA()} target=${target} secrets=infisical (PRODUCTION UNTESTED LAUNCH, rollback fc4ede79)`,
    );
    assert.equal(r.calls, "");
  }
  const edge = run({ env: "prod", target: "edge", dry: true });
  assert.equal(edge.rc, 0, edge.out);
  assert.deepEqual(plans(edge.lines), [{ target: "edge", steps: ["edge"] }], "no route step");
  assert.equal(edge.calls, "");
  for (const target of ["oversight", "everything", "seed", "seed-review"]) {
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
  setup();
  const head = () => git(join(paths.state, "wt-frontends"), "rev-parse", "HEAD");
  assert.equal(run({ sha: sha2, target: "sites", dry: true }).rc, 0);
  assert.equal(head(), sha2);
  assert.equal(
    readFileSync(
      join(paths.state, "wt-frontends/apps/academorix/landing/public/i18n/en.json"),
      "utf8",
    ),
    '{"second": true}\n',
  );
  assert.equal(run({ sha: sha1, target: "sites", dry: true }).rc, 0);
  assert.equal(head(), sha1);
  assert.equal(
    git(join(paths.state, "wt-frontends"), "status", "--porcelain", "--untracked-files=no"),
    "",
  );
});

// --- real runs ----------------------------------------------------------------------------------------------------

test("staging edge: keys from Infisical, then bindings check, deploy, route check-only and the real route run", () => {
  setup();
  const r = run({ target: "edge" });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(r.lines, [
    `frontends[staging] plan ${sha1} target=edge secrets=infisical (UNTESTED LAUNCH, staging)`,
    STAGING_KEYS,
    "frontends[staging] install all",
    "frontends[staging] edge wrangler deploy (staging)",
    "frontends[staging] edge rc=0",
    `frontends[staging] end ${sha1} rc=0`,
  ]);
  const order = [
    /^state infisical login --method=universal-auth --silent --plain --domain=\S+$/m,
    /^state infisical export --format=dotenv --env=staging --path=\/box\/deploy --projectId=\S+ --silent --domain=\S+$/m,
    /^wt-frontends pnpm install --frozen-lockfile$/m,
    /^wt-frontends node packages\/academorix\/cli\/src\/core\/scripts\/deploy\/cf-edge-bindings\.mjs staging$/m,
    /^edge pnpm exec wrangler deploy --env staging$/m,
    /^wt-frontends node packages\/academorix\/cli\/src\/core\/scripts\/deploy\/cf-edge-routes\.script\.mjs staging --check-only$/m,
    /^wt-frontends node packages\/academorix\/cli\/src\/core\/scripts\/deploy\/cf-edge-routes\.script\.mjs staging$/m,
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
  assert.doesNotMatch(r.calls, /cf-host-routes/);
  noValueIn(r.out + r.log + r.callEnv, "the run's output or log");
  argvHoldsNoSecret(r.calls, "the argv of every command");
});

test("production edge: a deploy with ZERO route commands, through the same keys path", () => {
  setup();
  const r = run({ env: "prod", target: "edge" });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(r.lines, [
    `frontends[prod] plan ${sha1} target=edge secrets=infisical (PRODUCTION UNTESTED LAUNCH, rollback fc4ede79)`,
    PROD_KEYS,
    PROD_NOTE,
    "frontends[prod] install all",
    "frontends[prod] edge wrangler deploy (prod, deploy only: no route step)",
    "frontends[prod] edge rc=0",
    `frontends[prod] end ${sha1} rc=0`,
  ]);
  assert.match(r.calls, /--env=prod --path=\/box\/deploy/);
  assert.match(
    r.calls,
    /^wt-frontends node packages\/academorix\/cli\/src\/core\/scripts\/deploy\/cf-edge-bindings\.mjs production$/m,
  );
  assert.match(r.calls, /^edge pnpm exec wrangler deploy --env $/m);
  // Zero route commands: no edge route step (check-only or real), no host routes, no sites routes.
  assert.doesNotMatch(r.calls, /cf-edge-routes|cf-host-routes|--check-only|--env staging/);
  assert.equal(r.calls.match(/wrangler/g).length, 1, r.calls);
  // No typed-commit prompt: the deploy tool's gates are the approval.
  assert.doesNotMatch(r.out, /Type the commit|aborted/);
  noValueIn(r.out + r.log + r.calls + r.callEnv, "the run's output, log or argv");
});

test("staging everything: all, sites, then the edge; Oversight before it; public keys reach the build, not the install", () => {
  setup();
  const r = run({ target: "everything" });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(r.lines, [
    `frontends[staging] plan ${sha1} target=everything secrets=infisical (UNTESTED LAUNCH, staging)`,
    STAGING_KEYS,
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
  assert.ok(
    at(/^oversight pnpm exec wrangler deploy/m) < at(/^edge pnpm exec wrangler deploy/m),
    r.calls,
  );
  assert.match(r.calls, /deploy cf-host-routes academorix\.com/);
  const env = r.callEnv.split("\n").filter((l) => l && !l.startsWith("infisical "));
  assert.match(env[0], /^pnpm token= .* sentry= .* inftoken= idsecret= /, "the install has no key");
  const steps = env.slice(1);
  assert.ok(steps.length > 0);
  for (const l of steps) {
    assert.match(
      l,
      /token=set ga=unset dsie=1 sentry=set gaid=set posthog= aud=set account=set /,
      l,
    );
  }
});

test("staging all never carries the edge (CTO ruling, 29 Nov)", () => {
  setup();
  const r = run({ target: "all" });
  assert.equal(r.rc, 0, r.out);
  assert.doesNotMatch(r.calls, /cf-edge|^edge /m);
  assert.deepEqual(
    r.lines.filter((l) => / rc=\d+$/.test(l)),
    [
      "frontends[staging] all rc=0",
      "frontends[staging] sites rc=0",
      `frontends[staging] end ${sha1} rc=0`,
    ],
  );
});

test("production all: no oversight, no edge, no route step of the edge", () => {
  setup();
  const r = run({ env: "prod", target: "all" });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(r.lines, [
    `frontends[prod] plan ${sha1} target=all secrets=infisical (PRODUCTION UNTESTED LAUNCH, rollback fc4ede79)`,
    PROD_KEYS,
    PROD_NOTE,
    "frontends[prod] install all",
    "frontends[prod] deploy-frontends prod all",
    "frontends[prod] all rc=0",
    "frontends[prod] deploy-frontends prod sites",
    "frontends[prod] sites rc=0",
    `frontends[prod] end ${sha1} rc=0`,
  ]);
  assert.doesNotMatch(r.calls, /oversight|cf-edge|^edge /m);
});

test("only the names a target takes reach its steps: nothing else of the folder, nothing that steers the shell", () => {
  setup();
  for (const target of ["everything", "seed"]) {
    const r = run({ target });
    assert.equal(r.rc, 0, `${target}: ${r.out}`);
    for (const l of r.callEnv.split("\n").filter((x) => x && !x.startsWith("infisical "))) {
      assert.match(
        l,
        / encore= inftoken= idsecret= crm= vitex= ldp= nodeopt= /,
        `encore-login's names, the token, the identity, CRM_HANDOFF, an unlisted VITE_ name, LD_PRELOAD and NODE_OPTIONS stay out: ${l}`,
      );
      assert.doesNotMatch(l, /nonexistent-fake-path/, l);
      assert.doesNotMatch(l, / ga=1 /, l);
    }
    assert.ok(!existsSync(paths.marker), "a BASH_ENV from the folder never ran");
  }
  // __unset__ is treated as not set (deploy-frontends.sh's placeholder).
  const r = run({ target: "oversight" });
  for (const l of r.callEnv.split("\n").filter((x) => x.startsWith("pnpm ")))
    assert.match(l, / posthog= /, l);
});

test("no value in any log, on any command line or in any file, and the CLI error file is gone", () => {
  setup();
  for (const opts of [
    { target: "everything" },
    { target: "seed" },
    { env: "prod", target: "edge" },
    { target: "edge", fail: "wrangler deploy" },
  ]) {
    const r = run(opts);
    noValueIn(r.out, `${JSON.stringify(opts)}: stdout/stderr`);
    noValueIn(r.log, `${JSON.stringify(opts)}: staging.log`);
    argvHoldsNoSecret(r.calls, `${JSON.stringify(opts)}: the argv of every command`);
    // The wrapper's own commands (git, the Infisical CLI, pnpm install) carry no value at all, the AUD tag included.
    noValueIn(
      r.calls
        .split("\n")
        .filter((l) => / (infisical|pnpm install)\b/.test(l))
        .join("\n"),
      `${JSON.stringify(opts)}: the wrapper's own commands`,
    );
    noValueIn(r.callEnv, `${JSON.stringify(opts)}: the environment report`);
    assert.deepEqual(filesHoldingAValue(), [], JSON.stringify(opts));
    assert.deepEqual(
      readdirSync(paths.state).filter((f) => f.startsWith(".fe-infisical.")),
      [],
      "the CLI error file is removed",
    );
  }
});

test("the box deploy identity is the only one used: the caller's Infisical, Cloudflare and CI settings change nothing", () => {
  setup();
  const caller = {
    GITHUB_ACTIONS: "1",
    GIT_DIR: join(tmp, "nowhere"),
    NODE_OPTIONS: "--require=/nonexistent/hook.js",
    npm_config_registry: "https://registry.example.invalid/",
    CLOUDFLARE_API_TOKEN: "fake-token-from-the-caller",
    INFISICAL_TOKEN: "fake-infisical-token-from-the-caller",
    INFISICAL_UNIVERSAL_AUTH_CLIENT_ID: "fake-caller-client-id",
    INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET: "fake-caller-client-secret",
    INFISICAL_API_URL: "https://infisical.example.invalid/api",
    INFISICAL_PROJECT_ID: "fake-caller-project",
    DEPLOY_IDENTITY: join(tmp, "another-identity.env"),
    DEPLOY_INFISICAL_PATH: "/somewhere-else",
  };
  const r = run({ target: "oversight", callerEnv: caller });
  assert.equal(r.rc, 0, r.out);
  // The fake login accepts only the identity file's client: the caller's was not used.
  assert.match(r.calls, new RegExp(`--domain=${DEFAULT_DOMAIN}$`, "m"));
  assert.match(r.calls, new RegExp(`--path=/box/deploy --projectId=${FAKE_PROJECT} `));
  assert.doesNotMatch(r.calls, /example\.invalid|somewhere-else|fake-caller/);
  const deploys = r.callEnv
    .split("\n")
    .filter((l) => l.startsWith("pnpm ") && !l.startsWith("pnpm token= "));
  assert.ok(deploys.length > 0, r.callEnv);
  for (const l of deploys) assert.match(l, /ga=unset dsie=1/, l);
  assert.doesNotMatch(
    r.out + r.log,
    /fake-token-from-the-caller|fake-infisical-token-from-the-caller/,
  );
  // A caller's token never stands in for the folder's: without it in the folder the run is refused.
  setup({ vault: { staging: HOSTILE } });
  const refusedRun = run({ target: "oversight", callerEnv: caller });
  assert.equal(refusedRun.rc, 1, refusedRun.out);
  assert.match(
    refusedRun.lines.at(-1),
    /REFUSED missing in Infisical staging:\/box\/deploy \(required\): CLOUDFLARE_API_TOKEN/,
  );
});

test("a caller that sets FE_CLEAN itself skips the restart, and still its Cloudflare token never stands in for the folder's", () => {
  setup({ vault: { staging: HOSTILE } });
  const r = refused(
    {
      target: "oversight",
      callerEnv: {
        FE_CLEAN: "1",
        PATH: `${paths.bin}:/usr/local/bin:/usr/bin:/bin`,
        HOME: paths.home,
        CLOUDFLARE_API_TOKEN: "fake-token-from-the-caller",
      },
    },
    /REFUSED missing in Infisical staging:\/box\/deploy \(required\): CLOUDFLARE_API_TOKEN$/,
    { infisical: true },
  );
  assert.doesNotMatch(r.out + r.log + r.calls, /fake-token-from-the-caller/);
});

test("the identity file's own Infisical address is used when it names one; its lines are parsed, never executed", () => {
  setup({
    identity: {
      text: [
        "# box deploy identity",
        `export INFISICAL_UNIVERSAL_AUTH_CLIENT_ID="${FAKE_CLIENT_ID}"`,
        `INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET='${FAKE_CLIENT_SECRET}'\r`,
        `INFISICAL_PROJECT_ID=${FAKE_PROJECT} # academorix-box-deploy`,
        "INFISICAL_API_URL=https://eu.infisical.com/api",
        `OTHER_NAME=$(touch ${paths.marker})`,
        "",
      ].join("\n"),
    },
  });
  const r = run({ target: "oversight" });
  assert.equal(r.rc, 0, r.out);
  assert.match(
    r.calls,
    /--projectId=fake-box-project-id --silent --domain=https:\/\/eu\.infisical\.com\/api$/m,
  );
  assert.ok(!existsSync(paths.marker), "nothing in the identity file was executed");
});

test("a step that fails does not hold back the next one; the wrapper ends with its rc", () => {
  setup();
  const r = run({ target: "all", fail: "@academorix/landing build:cf$" });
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
  setup();
  const r = run({ target: "everything", fail: "pnpm install" });
  assert.equal(r.rc, 1, r.out);
  assert.deepEqual(r.lines.slice(-3), [
    "frontends[staging] install all",
    `frontends[staging] install FAILED rc=1 (see ${join(paths.state, "fe-install.log")})`,
    `frontends[staging] end ${sha1} rc=1`,
  ]);
  assert.doesNotMatch(r.calls, /wrangler|opennextjs|cf-edge/);
});

test("the step output goes to fe-deploy.log as well as the deploy log", () => {
  setup();
  const r = run({ target: "oversight" });
  assert.equal(r.rc, 0, r.out);
  const fe = readFileSync(join(paths.state, "fe-deploy.log"), "utf8");
  assert.match(fe, /== oversight: ok/);
  assert.match(r.log, /== oversight: ok/);
});

test("seed, staging only: no install; SEED_KEY and SEED_API_URL from the folder, and no Cloudflare token", () => {
  setup();
  const r = run({ target: "seed" });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(r.lines, [
    `frontends[staging] plan ${sha1} target=seed secrets=infisical (UNTESTED LAUNCH, staging)`,
    "frontends[staging] keys from Infisical staging:/box/deploy (box deploy identity; names only): SEED_KEY SEED_API_URL",
    "frontends[staging] seed-env.sh staging (POST /ops/seed-demo, key on stdin only)",
    "frontends[staging] seed end rc=0",
  ]);
  assert.match(
    r.calls,
    /^seed-env\.sh staging-gcp seedkey=set url=https:\/\/seed\.example\.invalid token= encore=$/m,
  );
  assert.doesNotMatch(r.calls, /pnpm/);
});

// --- refusals: rc 1, nothing deployed -------------------------------------------------------------------------------

function refused(opts, pattern, { infisical = false } = {}) {
  const r = run(opts);
  assert.equal(r.rc, 1, r.out);
  assert.match(r.lines.at(-1), pattern, r.out);
  assert.match(r.lines.at(-1), /REFUSED/);
  if (infisical) {
    // Only the Infisical reads ran: no install, no build, no deploy.
    for (const line of r.calls.split("\n").filter(Boolean))
      assert.match(line, /^state infisical (login|export) /, line);
  } else {
    assert.equal(r.calls, "", "nothing ran");
  }
  noValueIn(r.out + r.log + r.calls, `the refusal ${pattern}`);
  assert.deepEqual(filesHoldingAValue(), []);
  return r;
}

test("refused: not started by the deploy tool, another deploy running, a bad sha, environment or target", () => {
  setup();
  refused({ lock: "none", target: "all" }, /not started by academorix-deploy/);
  refused({ lock: "held-elsewhere", target: "all" }, /another deploy is running/);
  refused({ sha: "abc123" }, /need the full 40-hex SHA/);
  refused({ sha: "0".repeat(40), dry: true }, /is not in the hub/);
  refused({ target: "nope" }, /unknown target 'nope'/);
  refused({ env: "dev" }, /FE_ENV must be staging or prod/);
  refused({ target: "seed-review" }, /seed-review is production only \(staging uses 'seed'\)/);
  refused({ env: "prod", target: "seed" }, /seed on production/);
  refused({ env: "prod", target: "oversight" }, /oversight is staging only/);
  refused({ env: "prod", target: "everything" }, /everything is staging only/);
  refused({ env: "prod", target: "edge", lock: "none" }, /not started by academorix-deploy/);
});

test("fail closed: the Cloudflare token missing, a placeholder or an empty folder refuses, naming CLOUDFLARE_API_TOKEN", () => {
  const without = STAGING_VAULT.filter((l) => !l.startsWith("CLOUDFLARE_API_TOKEN="));
  setup({ vault: { staging: without } });
  refused(
    { target: "edge" },
    /REFUSED missing in Infisical staging:\/box\/deploy \(required\): CLOUDFLARE_API_TOKEN$/,
    { infisical: true },
  );
  setup({ vault: { staging: [...without, "CLOUDFLARE_API_TOKEN='__unset__'"] } });
  refused({ target: "all" }, /\(required\): CLOUDFLARE_API_TOKEN$/, { infisical: true });
  setup({ vault: { prod: null } });
  refused(
    { env: "prod", target: "edge" },
    /REFUSED missing in Infisical prod:\/box\/deploy \(required\): CLOUDFLARE_API_TOKEN$/,
    { infisical: true },
  );
  setup({ vault: { staging: STAGING_VAULT.filter((l) => !l.startsWith("SEED_API_URL=")) } });
  refused({ target: "seed" }, /\(required\): SEED_API_URL$/, { infisical: true });
  setup({ vault: { staging: HOSTILE } });
  refused({ target: "seed" }, /\(required\): SEED_KEY SEED_API_URL$/, { infisical: true });
});

test("fail closed: the box identity missing, open to other users, malformed or incomplete; no Infisical call", () => {
  setup({ identity: { text: null } });
  refused({ target: "edge" }, /the box deploy identity .*infisical\.env is missing or unreadable/);
  setup({ identity: { mode: 0o644 } });
  refused({ target: "edge" }, /accessible to other users \(mode 644\)/);
  setup({
    identity: { text: `${IDENTITY_TEXT}this is not a setting line ${FAKE_CLIENT_SECRET}\n` },
  });
  refused({ target: "edge" }, /infisical\.env line 4 is not NAME=value/);
  for (const name of [
    "INFISICAL_UNIVERSAL_AUTH_CLIENT_ID",
    "INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET",
    "INFISICAL_PROJECT_ID",
  ]) {
    const text = IDENTITY_TEXT.split("\n")
      .filter((l) => !l.startsWith(`${name}=`))
      .join("\n");
    setup({ identity: { text } });
    refused({ target: "edge" }, new RegExp(`infisical\\.env has no ${name}$`));
  }
});

test("fail closed: a refused login, an empty token or an unreadable folder refuses with the CLI's text, never a value", () => {
  setup();
  const login = refused(
    { target: "edge", infisicalFail: "login" },
    /Infisical login refused for the box deploy identity: error: universal auth refused/,
    { infisical: true },
  );
  assert.doesNotMatch(login.calls, /infisical export/, "no read after a refused login");
  refused({ target: "edge", infisicalFail: "empty-token" }, /Infisical login refused/, {
    infisical: true,
  });
  refused(
    { env: "prod", target: "edge", infisicalFail: "export" },
    /Infisical prod:\/box\/deploy could not be read with the box deploy identity: error: 403/,
    { infisical: true },
  );
});

test("fail closed: a value that is not one quoted line, or a name listed twice, refuses without showing it", () => {
  const without = STAGING_VAULT.filter((l) => !l.startsWith("CLOUDFLARE_API_TOKEN="));
  setup({
    vault: { staging: [...without, `CLOUDFLARE_API_TOKEN='${FAKE_TOKEN}`, "second-line'"] },
  });
  refused({ target: "edge" }, /the value of CLOUDFLARE_API_TOKEN is not a single quoted line/, {
    infisical: true,
  });
  setup({ vault: { staging: [...STAGING_VAULT, `CLOUDFLARE_API_TOKEN='${FAKE_TOKEN}'`] } });
  refused({ target: "edge" }, /lists CLOUDFLARE_API_TOKEN twice/, { infisical: true });
});

// --- the wrapper's source -------------------------------------------------------------------------------------------

test("the wrapper's commands: git, infisical login (Universal Auth) and export, pnpm install, deploy-frontends.sh, seed-env.sh", () => {
  const src = readFileSync(WRAPPER_SRC, "utf8");
  const code = src
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("#"))
    .join("\n");
  assert.doesNotMatch(
    code,
    /curl|api\.cloudflare|cf-edge-routes|pnpm exec|infisical (run|secrets)/,
  );
  const calls = Array.from(code.matchAll(/\binfisical (\w+)/g), (m) => m[1]);
  assert.deepEqual([...new Set(calls)].sort(), ["export", "login"]);
  assert.match(code, /infisical login --method=universal-auth --silent --plain/);
  assert.match(code, /pnpm install --frozen-lockfile/);
  assert.match(
    code,
    /bash packages\/academorix\/cli\/src\/core\/scripts\/deploy\/deploy-frontends\.sh/,
  );
  // No secret file on the box: the old settings files are gone from the code.
  assert.doesNotMatch(code, /frontends-\$FE_ENV\.env|public-build-|SETTINGS=/);
  // The identity path is a box constant, never read from the environment.
  assert.doesNotMatch(code, /DEPLOY_IDENTITY|\$\{INFISICAL_API_URL/);
});

test("the public build keys the wrapper takes are exactly deploy-frontends.sh's VITE_* / NEXT_PUBLIC_* optional keys", () => {
  const list = (text, name) => {
    const m = new RegExp(`^${name}=\\(([^)]*)\\)`, "m").exec(text);
    assert.ok(m, `${name} is defined`);
    return m[1].split(/\s+/).filter(Boolean);
  };
  const wrapperKeys = list(readFileSync(WRAPPER_SRC, "utf8"), "PUBLIC_KEYS");
  const scriptKeys = list(readFileSync(DEPLOY_SCRIPT, "utf8"), "OPTIONAL_KEYS").filter((k) =>
    /^(VITE|NEXT_PUBLIC)_/.test(k),
  );
  assert.deepEqual(wrapperKeys, scriptKeys);
  assert.ok(!wrapperKeys.includes("CRM_HANDOFF"));
});

// --- deploy split (owner yes "split", FIG-88, 30 Nov 2026; ACA-2928) ------------------------------------------------
// The deploy tool decides WHEN these two may skip the backend match (packages/academorix/cli/__tests__/box/academorix-deploy.test.mjs); the wrapper
// decides WHAT they deploy and refuses them in the wrong environment.

test("deploy split, dry run: staging frontends-only lists every front end and the edge, exactly like everything", () => {
  setup();
  const r = run({ target: "frontends-only", dry: true });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(plans(r.lines), [
    ...PLAN_ALL,
    { target: "edge", steps: ["edge", "edge route step"] },
  ]);
  assert.deepEqual(plans(r.lines), plans(run({ target: "everything", dry: true }).lines));
  assert.equal(r.calls, "");
});

test("deploy split, dry run: production edge-maintenance lists the edge deploy alone, no route step", () => {
  setup();
  const r = run({ env: "prod", target: "edge-maintenance", dry: true });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(plans(r.lines), [{ target: "edge", steps: ["edge"] }]);
  assert.equal(
    r.lines[0],
    `frontends[prod] plan ${sha1} target=edge-maintenance secrets=infisical (PRODUCTION UNTESTED LAUNCH, rollback fc4ede79)`,
  );
  assert.equal(r.calls, "");
});

test("deploy split: production edge-maintenance deploys academorix-edge alone, with ZERO route commands", () => {
  setup();
  const r = run({ env: "prod", target: "edge-maintenance" });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(r.lines, [
    `frontends[prod] plan ${sha1} target=edge-maintenance secrets=infisical (PRODUCTION UNTESTED LAUNCH, rollback fc4ede79)`,
    PROD_KEYS,
    PROD_NOTE,
    "frontends[prod] install all",
    "frontends[prod] edge wrangler deploy (prod, edge-maintenance: academorix-edge alone, deploy only: no route step)",
    "frontends[prod] edge rc=0",
    `frontends[prod] end ${sha1} rc=0`,
  ]);
  assert.match(r.calls, /^edge pnpm exec wrangler deploy --env $/m);
  assert.equal(r.calls.match(/wrangler/g).length, 1, r.calls);
  // Nothing but the edge: no console, landing, help centre, Ops, sites, and no route command of any kind.
  assert.doesNotMatch(r.calls, /^(console|web|docs|operator|oversight|sites) /m);
  assert.doesNotMatch(r.calls, /cf-edge-routes|cf-host-routes|--check-only|--env staging/);
  noValueIn(r.out + r.log + r.calls + r.callEnv, "the run's output, log or argv");
});

test("deploy split: staging frontends-only runs all, sites, then the edge with its route step", () => {
  setup();
  const r = run({ target: "frontends-only" });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(
    r.lines.filter((l) => / rc=\d+$/.test(l)),
    [
      "frontends[staging] all rc=0",
      "frontends[staging] sites rc=0",
      "frontends[staging] edge rc=0",
      `frontends[staging] end ${sha1} rc=0`,
    ],
  );
  assert.match(r.calls, /^edge pnpm exec wrangler deploy --env staging$/m);
  assert.match(
    r.calls,
    /^wt-frontends node packages\/academorix\/cli\/src\/core\/scripts\/deploy\/cf-edge-routes\.script\.mjs staging --check-only$/m,
  );
  noValueIn(r.out + r.log + r.callEnv, "the run's output or log");
  argvHoldsNoSecret(r.calls, "the argv of every command");
});

test("deploy split w2: production frontends-only (gated, switched and approved by the deploy tool) runs all, then sites, never the edge", () => {
  setup();
  const dry = run({ env: "prod", target: "frontends-only", dry: true });
  assert.equal(dry.rc, 0, dry.out);
  assert.deepEqual(plans(dry.lines), plans(run({ env: "prod", target: "all", dry: true }).lines));
  assert.ok(!plans(dry.lines).some((p) => p.target === "edge"), JSON.stringify(plans(dry.lines)));
  const r = run({ env: "prod", target: "frontends-only" });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(
    r.lines.filter((l) => / rc=\d+$/.test(l)),
    ["frontends[prod] all rc=0", "frontends[prod] sites rc=0", `frontends[prod] end ${sha1} rc=0`],
  );
  assert.doesNotMatch(r.calls, /^edge |cf-edge-routes/m); // the edge Worker is edge-maintenance's alone
  noValueIn(r.out + r.log + r.callEnv, "the run's output or log");
});

test("deploy split: edge-maintenance is refused on staging, and both split targets need the tool's lock", () => {
  setup();
  for (const dry of [false, true]) {
    refused(
      { env: "staging", target: "edge-maintenance", dry },
      /edge-maintenance is production only/,
    );
  }
  refused(
    { env: "prod", target: "edge-maintenance", lock: "none" },
    /not started by academorix-deploy/,
  );
  refused({ target: "frontends-only", lock: "none" }, /not started by academorix-deploy/);
  refused(
    { env: "prod", target: "frontends-only", lock: "none" },
    /not started by academorix-deploy/,
  );
});
