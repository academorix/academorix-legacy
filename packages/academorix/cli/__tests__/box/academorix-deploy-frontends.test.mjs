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
//   - the deploy checkout holds the sha's tracked tree and nothing else (CTO, 30 Nov; ported from
//     fix/box-wrapper-clean-checkout-2026-11-30): `git clean -ffdx` leaves no ignored
//     apps/academorix/landing/.env.production.local, other .env*, build output, nested repository or node_modules
//     behind, every tracked file matches the commit, a nested .git in a tracked folder (which git never removes) is
//     removed, skip-worktree and assume-unchanged marks are cleared, the clean never runs outside the deploy checkout
//     (nor touches a folder a linked checkout points to), and the run stops before any key or install when the
//     checkout is not exact (mutants of the clean step fail these tests);
//   - no ad name comes from the box path (console-no-pixel r2, ACA-2867; restored from 991bd5235b): the wrapper never
//     names, takes, exports or passes the landing's production ad switch or the console's three ad ids, from its folder
//     or from the caller (any VITE_* / NEXT_PUBLIC_* name the caller exported is dropped, with or without FE_CLEAN);
//     production ad pixels switch on only through the landing's reviewed code (ad-pixels.function.ts, G13);
// and that the wrapper is still the thin layer the deploy tool needs (checkout, lock, empty environment, log lines).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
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
// The repository's own ignore rules: the fixture commits carry them, so the files planted below are really IGNORED
// (git check-ignore says so), the kind the old `git clean -fd` left in place.
const GITIGNORE = join(here, "..", "..", "..", "..", "..", ".gitignore");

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
// The landing's production ad switch (the name the ad-tags work gave it, ACA-2867). The box path never takes it, so
// the tests below plant it everywhere the box could see it: in both folders and in the caller's environment.
const PROD_AD_SWITCH = "NEXT_PUBLIC_AD_PIXELS_PRODUCTION";
// The console's three former ad ids (its sign-up pixel and Google Ads tag): the console carries no ad tag (CTO ruling,
// console-no-pixel), so the box never passes them either.
const CONSOLE_AD_KEYS = [
  "VITE_META_PIXEL_ID",
  "VITE_GOOGLE_ADS_ID",
  "VITE_GOOGLE_ADS_SIGNUP_LABEL",
];
// Every ad name the box path must never take, name, export or pass.
const NEVER_FROM_BOX = [...CONSOLE_AD_KEYS, PROD_AD_SWITCH];
// The approved path for production ad pixels: the landing's reviewed code (G13, ACA-2109), never a build name.
const LANDING_AD_PIXELS = join(
  here,
  "..",
  "..",
  "..",
  "..",
  "..",
  "apps/academorix/landing/src/functions/ad-pixels.function.ts",
);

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

// What an earlier run, a hand-made file or a hostile leftover could leave in the deploy checkout. Every value is fake.
const LANDING = "apps/academorix/landing";
const CONSOLE = "apps/academorix/console";
const PLANTED_VALUE = "fake-planted-leftover-value-for-tests";
const PLANTED_FILES = [
  [`${LANDING}/.env.production.local`, `NEXT_PUBLIC_META_PIXEL_ID=${PLANTED_VALUE}\n`], // .env.*.local
  [`${CONSOLE}/.env.production`, `VITE_POSTHOG_KEY=${PLANTED_VALUE}\n`], // .env.*
  [".env", `CLOUDFLARE_API_TOKEN=${PLANTED_VALUE}\n`], // .env
  [`${LANDING}/.next/BUILD_ID`, "planted-build\n"], // build output
  [`${CONSOLE}/dist/index.html`, "<!-- planted build -->\n"],
  [`${CONSOLE}/.turbo/cache.json`, "{}\n"],
  ["node_modules/.env", `NEXT_PUBLIC_GA_ID=${PLANTED_VALUE}\n`], // node_modules leftovers
  ["node_modules/leftover-pkg/index.js", "module.exports = 'planted';\n"],
  [`${LANDING}/node_modules/.env`, `NEXT_PUBLIC_GA_ID=${PLANTED_VALUE}\n`],
  [`${LANDING}/.open-next/nested/worker.js`, "// planted, inside a nested repository\n"], // second -f or .git removal
  [`${LANDING}/stray-untracked.txt`, "planted\n"], // untracked, not ignored
];
const IGNORED = PLANTED_FILES.map(([rel]) => rel).filter(
  (rel) => rel !== `${LANDING}/stray-untracked.txt`,
);
const PLANTED_LIST = PLANTED_FILES.map(([rel]) => rel).join(" ");

// A stub logs "<cwd basename> <name> <args>" and, beside it, which environment it was started with (names and "set",
// never a value). It also records which planted leftovers its checkout held when it ran (calls.log.leftover: its cwd,
// name and first argument only, so no argv value lands there). It fails (rc 1) when that line matches the pattern in
// fail.txt.
const stub = (calls, failFile) => `#!/usr/bin/env bash
line="$(basename "$PWD") $(basename "$0") $*"
printf '%s\\n' "$line" >> ${calls}
top="$(git rev-parse --show-toplevel 2>/dev/null || true)"
if [ -n "$top" ]; then
  left=""
  for rel in ${PLANTED_LIST}; do if [ -e "$top/$rel" ]; then left="$left $rel"; fi; done
  printf '%s %s %s leftovers:%s\\n' "$(basename "$PWD")" "$(basename "$0")" "\${1:-}" "\${left:- none}" >> ${calls}.leftover
fi
printf '%s token=%s ga=%s dsie=%s sentry=%s gaid=%s posthog=%s aud=%s account=%s seed=%s encore=%s inftoken=%s idsecret=%s crm=%s vitex=%s ldp=%s nodeopt=%s adprod=%s consolead=%s path=%s\\n' \\
  "$(basename "$0")" "\${CLOUDFLARE_API_TOKEN:+set}" "\${GITHUB_ACTIONS:-unset}" "\${DEPLOY_SECRETS_IN_ENV:-unset}" \\
  "\${VITE_SENTRY_DSN:+set}" "\${NEXT_PUBLIC_GA_ID:+set}" "\${VITE_POSTHOG_KEY:+set}" "\${CF_ACCESS_AUD:+set}" \\
  "\${CLOUDFLARE_ACCOUNT_ID:+set}" "\${SEED_KEY:+set}" "\${ENCORE_CLIENT_SECRET:+set}\${ENCORE_CLIENT_ID:+set}" \\
  "\${INFISICAL_TOKEN:+set}" "\${INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET:+set}" "\${CRM_HANDOFF:+set}" \\
  "\${VITE_FEATURE_FAKE:+set}" "\${LD_PRELOAD:+set}" "\${NODE_OPTIONS:+set}" "\${${PROD_AD_SWITCH}+set}" \\
  "\${VITE_META_PIXEL_ID+set}\${VITE_GOOGLE_ADS_ID+set}\${VITE_GOOGLE_ADS_SIGNUP_LABEL+set}" "$PATH" >> ${calls}.env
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
  // the apps deploy-frontends.sh names, at their Window B homes (console, venue, operator, oversight, web, docs, sites)
  const APPS = {
    console: "apps/academorix/console",
    venue: "apps/academorix/venue",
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
  copyFileSync(GITIGNORE, join(repo, ".gitignore"));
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
// names, a server switch, the landing's production ad switch, an unlisted VITE_ name and names that would steer the
// shell, the loader, node, git or CI: none of them may reach a step.
const HOSTILE = [
  `ENCORE_CLIENT_ID='${FAKE_ENCORE_ID}'`,
  `ENCORE_CLIENT_SECRET='${FAKE_ENCORE_SECRET}'`,
  "CRM_HANDOFF='on'",
  `${PROD_AD_SWITCH}='on'`,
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
  wrapperPath = wrapper,
  state = paths.state,
} = {}) {
  writeFileSync(paths.calls, "");
  writeFileSync(`${paths.calls}.env`, "");
  writeFileSync(`${paths.calls}.leftover`, "");
  writeFileSync(paths.fail, fail);
  writeFileSync(paths.infisicalFail, infisicalFail);
  writeFileSync(join(state, "staging.log"), "");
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
      LOCKFILE: join(state, ".lock"),
      FEENV: env,
      WRAPPER: wrapperPath,
      ...callerEnv,
    },
  });
  const log = readFileSync(join(state, "staging.log"), "utf8");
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
    leftover: readFileSync(`${paths.calls}.leftover`, "utf8"),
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
      "venue",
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
const CHECKOUT_LINE = (env, sha = sha1) =>
  `frontends[${env}] checkout ${sha}: exact (git clean -ffdx, nothing untracked or ignored left)`;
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

// --- the clean checkout (CTO, 30 Nov; ACA-2864) ----------------------------------------------------------------------

const WT = () => join(paths.state, "wt-frontends");
// The wrapper's code without its comment lines, continuation lines joined.
const wrapperCode = () =>
  readFileSync(WRAPPER_SRC, "utf8")
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("#"))
    .join("\n")
    .replace(/\\\n\s*/g, " ");

// Plants every leftover of PLANTED_FILES in the deploy checkout (one of them inside a nested repository), changes a
// tracked file, and hides a change to another behind an assume-unchanged mark. Proves the planted files are really
// ignored by the repository's rules (so `git clean -fd` without -x would leave them).
function plantLeftovers() {
  const wt = WT();
  for (const [rel, text] of PLANTED_FILES) {
    mkdirSync(dirname(join(wt, rel)), { recursive: true });
    writeFileSync(join(wt, rel), text);
  }
  git(join(wt, "apps/academorix/landing/.open-next/nested"), "init", "--quiet");
  writeFileSync(join(wt, "apps/academorix/landing/public/i18n/en.json"), '{"planted": true}\n');
  writeFileSync(join(wt, "apps/academorix/landing/wrangler.jsonc"), '{"planted": true}\n');
  git(wt, "update-index", "--assume-unchanged", "apps/academorix/landing/wrangler.jsonc");
  for (const rel of IGNORED) {
    const r = spawnSync("git", ["check-ignore", "-q", "--", rel], { cwd: wt, env: gitEnv });
    assert.equal(r.status, 0, `${rel} is ignored by the repository's rules`);
  }
  const untracked = spawnSync(
    "git",
    ["check-ignore", "-q", "--", "apps/academorix/landing/stray-untracked.txt"],
    {
      cwd: wt,
      env: gitEnv,
    },
  );
  assert.equal(untracked.status, 1, "the stray file is untracked, not ignored");
}

// Every way the deploy checkout differs from the commit sha: HEAD, a missing, extra or changed file, an empty
// directory left behind, a marked index entry. An empty list is an exact checkout.
function differencesFrom(sha) {
  const wt = WT();
  const problems = [];
  if (git(wt, "rev-parse", "HEAD") !== sha) problems.push(`HEAD is not ${sha}`);
  const tree = new Map();
  for (const l of git(wt, "ls-tree", "-r", "--full-tree", sha).split("\n").filter(Boolean)) {
    const [meta, path] = l.split("\t");
    tree.set(path, meta.split(" ")[2]);
  }
  const onDisk = [];
  const walk = (dir, rel) => {
    for (const name of readdirSync(dir)) {
      if (rel === "" && name === ".git") continue;
      const p = join(dir, name);
      const r = rel ? `${rel}/${name}` : name;
      if (lstatSync(p).isDirectory()) {
        const filesBefore = onDisk.length;
        walk(p, r);
        if (onDisk.length === filesBefore) problems.push(`directory with no tracked file: ${r}`);
      } else onDisk.push(r);
    }
  };
  walk(wt, "");
  for (const r of onDisk) if (!tree.has(r)) problems.push(`not in ${sha}: ${r}`);
  for (const r of tree.keys()) if (!onDisk.includes(r)) problems.push(`missing: ${r}`);
  const present = [...tree.keys()].filter((r) => onDisk.includes(r));
  const hashed = spawnSync("git", ["hash-object", "--stdin-paths"], {
    cwd: wt,
    env: gitEnv,
    encoding: "utf8",
    input: `${present.join("\n")}\n`,
  });
  assert.equal(hashed.status, 0, hashed.stderr);
  hashed.stdout
    .trim()
    .split("\n")
    .forEach((id, i) => {
      if (id !== tree.get(present[i])) problems.push(`differs from ${sha}: ${present[i]}`);
    });
  for (const l of git(wt, "ls-files", "-v").split("\n"))
    if (!l.startsWith("H ")) problems.push(`marked index entry: ${l}`);
  return problems;
}
const plantedLeft = () =>
  PLANTED_FILES.map(([rel]) => rel).filter((rel) => existsSync(join(WT(), rel)));

test("the checkout leaves no ignored file behind: .env.production.local, other .env*, build output, node_modules", () => {
  setup();
  assert.equal(run({ target: "sites", dry: true }).rc, 0, "the checkout exists");
  for (const sha of [sha2, sha1]) {
    plantLeftovers();
    assert.ok(existsSync(join(WT(), "apps/academorix/landing/.env.production.local")));
    const r = run({ sha, target: "sites", dry: true });
    assert.equal(r.rc, 0, r.out);
    assert.deepEqual(plantedLeft(), [], "every planted file is gone");
    assert.equal(existsSync(join(WT(), "apps/academorix/landing/.env.production.local")), false);
    assert.equal(existsSync(join(WT(), "apps/academorix/console/.env.production")), false);
    assert.equal(
      existsSync(join(WT(), "node_modules")),
      false,
      "node_modules is not kept: the install relinks it",
    );
    assert.equal(existsSync(join(WT(), "apps/academorix/landing/node_modules")), false);
    assert.equal(
      existsSync(join(WT(), "apps/academorix/landing/.open-next")),
      false,
      "the nested repository is gone too",
    );
    assert.deepEqual(differencesFrom(sha), [], "tracked files and HEAD are exactly the sha");
    assert.ok(r.lines.includes(CHECKOUT_LINE("staging", sha)), r.out);
    noValueIn(r.out + r.log, "the run's output or log", [PLANTED_VALUE]);
  }
});

test("a real run: the install and every step find the checkout already clean, and no planted value reaches a log", () => {
  setup();
  assert.equal(run({ target: "sites", dry: true }).rc, 0);
  plantLeftovers();
  const r = run({ env: "prod", target: "all" });
  assert.equal(r.rc, 0, r.out);
  assert.match(r.leftover, /^wt-frontends pnpm install leftovers: none$/m, r.leftover);
  const seen = r.leftover.split("\n").filter(Boolean);
  assert.ok(seen.length > 1, r.leftover);
  for (const l of seen) assert.match(l, / leftovers: none$/, l);
  assert.deepEqual(r.lines.slice(0, 2), [
    `frontends[prod] plan ${sha1} target=all secrets=infisical (PRODUCTION UNTESTED LAUNCH, rollback fc4ede79)`,
    CHECKOUT_LINE("prod"),
  ]);
  assert.deepEqual(differencesFrom(sha1), []);
  noValueIn(r.out + r.log + r.calls + r.callEnv, "the run's output, log or commands", [
    PLANTED_VALUE,
  ]);
});

// The wrapper under test with one exact change; the change must be there.
function mutant(name, edits) {
  let text = readFileSync(wrapper, "utf8");
  for (const [from, to] of edits) {
    assert.equal(text.split(from).length, 2, `${name}: '${from}' is in the wrapper exactly once`);
    text = text.replace(from, to);
  }
  const p = join(tmp, `mutant-${name}`);
  writeFileSync(p, text);
  chmodSync(p, 0o755);
  return p;
}
const CLEAN = "clean --quiet -ffdx ||";
const CLEAN_CMD = 'git -c "safe.directory=$HUB" -C "$clean_target" clean --quiet -ffdx ||';
const UNMARK_AU =
  '"${g[@]}" ls-files -z | "${g[@]}" update-index --no-assume-unchanged -z --stdin ||';
const UNMARK_SW = '"${g[@]}" ls-files -z | "${g[@]}" update-index --no-skip-worktree -z --stdin ||';
const NESTED_RM = 'rm -rf -- "$nested_git_path" || die "cannot remove a nested .git in $WT"';
const NESTED_CHECK = '[ -z "$nested" ] || die';
const VERIFY = '[ -z "$left" ] || die';
const MARKS = "if printf '%s\\n' \"$marks\" | grep -qv '^H '; then";

test("mutants of the clean step fail: without -x, without the second -f and the .git removal, the clean, the checks or the unmarking", () => {
  setup();
  const mutants = [
    mutant("no-x", [[CLEAN, "clean --quiet -ffd ||"]]),
    // The nested repository of plantLeftovers is in an untracked folder: the .git removal makes it plain files that
    // `clean -fdx` takes, so the second -f is belt and braces; without both it stays.
    mutant("one-f-no-nested-rm", [
      [CLEAN, "clean --quiet -fdx ||"],
      [NESTED_RM, "true"],
    ]),
    mutant("no-clean", [[CLEAN_CMD, "true ||"]]),
    mutant("no-x-no-check", [
      [CLEAN, "clean --quiet -ffd ||"],
      [VERIFY, "true || die"],
    ]),
    mutant("no-unmark", [
      [UNMARK_AU, "true ||"],
      [UNMARK_SW, "true ||"],
    ]),
    mutant("no-unmark-no-check", [
      [UNMARK_AU, "true ||"],
      [UNMARK_SW, "true ||"],
      [MARKS, "if false; then"],
    ]),
  ];
  for (const m of mutants) {
    assert.equal(run({ target: "sites", dry: true }).rc, 0, "the real wrapper resets the checkout");
    plantLeftovers();
    const r = run({ target: "sites", dry: true, wrapperPath: m });
    const exact = r.rc === 0 && plantedLeft().length === 0 && differencesFrom(sha1).length === 0;
    assert.equal(exact, false, `${m}: the clean-checkout test must fail (rc ${r.rc})`);
  }
  // The real wrapper passes the same test.
  assert.equal(run({ target: "sites", dry: true }).rc, 0);
  plantLeftovers();
  const r = run({ target: "sites", dry: true });
  assert.equal(
    r.rc === 0 && plantedLeft().length === 0 && differencesFrom(sha1).length === 0,
    true,
    r.out,
  );
});

test("a checkout that is not exact after the clean stops the run before any key, install or step", () => {
  setup();
  assert.equal(run({ target: "sites", dry: true }).rc, 0);
  plantLeftovers();
  // Without -x the ignored files stay: the wrapper's own check must refuse, naming no path's content.
  const r = run({
    target: "all",
    wrapperPath: mutant("refuse-no-x", [[CLEAN, "clean --quiet -ffd ||"]]),
  });
  assert.equal(r.rc, 1, r.out);
  assert.ok(
    r.lines.some((l) =>
      /^frontends\[staging\] REFUSED .*is not exactly [0-9a-f]{40} after the clean: \d+ path\(s\) left$/.test(
        l,
      ),
    ),
    r.out,
  );
  assert.equal(r.calls, "", "no Infisical call, no install, no step");
  noValueIn(r.out + r.log, "the refusal", [PLANTED_VALUE]);
});

test("the clean runs only in the deploy checkout: a checkout inside another repository is refused, nothing cleaned", () => {
  setup();
  // An outer repository (its origin the hub) holds the state folder; the deploy checkout's .git is not a repository,
  // so git would find the outer one. Without the guard the wrapper would check the sha out there and clean it.
  const outer = join(tmp, "outer");
  rmSync(outer, { recursive: true, force: true });
  mkdirSync(join(outer, "state", "wt-frontends", ".git"), { recursive: true });
  writeFileSync(join(outer, ".gitignore"), "*.local\nstate/\n");
  writeFileSync(join(outer, "README"), "outer\n");
  git(outer, "init", "--quiet");
  git(outer, "add", "-A");
  git(outer, "commit", "--quiet", "--no-gpg-sign", "-m", "outer");
  git(outer, "remote", "add", "origin", paths.hub);
  const outerHead = git(outer, "rev-parse", "HEAD");
  writeFileSync(join(outer, "keep.local"), "an ignored file of the outer repository\n");
  writeFileSync(join(outer, "state", ".lock"), "");
  const src = readFileSync(wrapper, "utf8");
  assert.equal(src.split(`STATE=${paths.state}\n`).length, 2);
  const guarded = join(tmp, "wrapper-outer");
  writeFileSync(guarded, src.replace(`STATE=${paths.state}\n`, `STATE=${join(outer, "state")}\n`));
  chmodSync(guarded, 0o755);
  const r = run({ target: "sites", dry: true, wrapperPath: guarded, state: join(outer, "state") });
  assert.equal(r.rc, 1, r.out);
  assert.ok(
    r.lines.some((l) =>
      /REFUSED .*wt-frontends is not the top level of its own checkout: nothing cleaned$/.test(l),
    ),
    r.out,
  );
  assert.ok(
    existsSync(join(outer, "keep.local")),
    "the outer repository's ignored file is still there",
  );
  assert.equal(
    git(outer, "rev-parse", "HEAD"),
    outerHead,
    "the outer repository's HEAD did not move",
  );
  assert.equal(readFileSync(join(outer, "README"), "utf8"), "outer\n");
});

test("a caller's GIT_* settings never steer the checkout, even when it skipped the empty-environment restart", () => {
  setup();
  const decoy = join(tmp, "decoy-index");
  rmSync(decoy, { force: true });
  assert.equal(run({ target: "sites", dry: true }).rc, 0);
  plantLeftovers();
  const r = run({
    target: "sites",
    dry: true,
    callerEnv: { FE_CLEAN: "1", GIT_INDEX_FILE: decoy, GIT_CEILING_DIRECTORIES: tmp },
  });
  assert.equal(r.rc, 0, r.out);
  assert.equal(existsSync(decoy), false, "git used the checkout's own index");
  assert.deepEqual(plantedLeft(), []);
  assert.deepEqual(differencesFrom(sha1), []);
});

// A nested .git in two tracked folders: a whole repository in apps/academorix/landing whose config runs a command on any git status
// there (core.fsmonitor), and a "gitdir:" file in apps/academorix/console naming a repository outside the checkout. git never
// lists, cleans or reports either. Proves both folders are repositories of their own before the run.
function plantNestedGit() {
  const wt = WT();
  const fsmonitorRan = join(tmp, "fsmonitor-ran");
  rmSync(fsmonitorRan, { force: true });
  const hook = join(tmp, "fsmonitor-hook.sh");
  writeFileSync(hook, `#!/bin/sh\ntouch ${fsmonitorRan}\n`);
  chmodSync(hook, 0o755);
  rmSync(join(wt, "apps/academorix/landing/.git"), { recursive: true, force: true });
  git(join(wt, "apps/academorix/landing"), "init", "--quiet");
  git(join(wt, "apps/academorix/landing"), "config", "core.fsmonitor", hook);
  const foreign = join(tmp, "foreign-repo");
  rmSync(foreign, { recursive: true, force: true });
  mkdirSync(foreign);
  git(foreign, "init", "--quiet");
  writeFileSync(join(wt, "apps/academorix/console/.git"), `gitdir: ${join(foreign, ".git")}\n`);
  for (const app of [LANDING, CONSOLE])
    assert.equal(
      realpathSync(git(join(wt, app), "rev-parse", "--show-toplevel")),
      realpathSync(join(wt, app)),
      `${app} is a repository of its own before the run`,
    );
  return { fsmonitorRan, foreign };
}
const nestedGitLeft = () =>
  ["apps/academorix/landing/.git", "apps/academorix/console/.git"].filter((rel) => {
    try {
      lstatSync(join(WT(), rel));
      return true;
    } catch {
      return false;
    }
  });

test("a nested .git in a tracked folder (a repository or a gitdir file) is removed, which no git clean does", () => {
  setup();
  assert.equal(run({ target: "sites", dry: true }).rc, 0);
  for (const sha of [sha2, sha1]) {
    const { fsmonitorRan, foreign } = plantNestedGit();
    writeFileSync(
      join(WT(), "apps/academorix/landing/.env.production.local"),
      `NEXT_PUBLIC_GA_ID=${PLANTED_VALUE}\n`,
    );
    const r = run({ sha, target: "sites", dry: true });
    assert.equal(r.rc, 0, r.out);
    assert.deepEqual(nestedGitLeft(), [], "both nested .git paths are gone");
    assert.equal(existsSync(join(WT(), "apps/academorix/landing/.env.production.local")), false);
    for (const app of [LANDING, CONSOLE])
      assert.equal(
        realpathSync(git(join(WT(), app), "rev-parse", "--show-toplevel")),
        realpathSync(WT()),
        `${app} belongs to the deploy checkout again`,
      );
    assert.ok(
      existsSync(join(foreign, ".git", "HEAD")),
      "the repository a gitdir file named is untouched",
    );
    assert.equal(existsSync(fsmonitorRan), false, "no command of the planted config ran");
    assert.deepEqual(differencesFrom(sha), []);
    assert.ok(r.lines.includes(CHECKOUT_LINE("staging", sha)), r.out);
    noValueIn(r.out + r.log, "the run's output or log", [PLANTED_VALUE, foreign]);
  }
});

test("mutants of the nested .git step fail: without the removal the run is refused, without the check too it is not exact", () => {
  setup();
  // Without the removal, the check after the clean refuses before any key, install or step, by a count only.
  assert.equal(run({ target: "sites", dry: true }).rc, 0);
  const { foreign } = plantNestedGit();
  const noRemoval = run({
    target: "all",
    wrapperPath: mutant("no-nested-rm", [[NESTED_RM, "true"]]),
  });
  assert.equal(noRemoval.rc, 1, noRemoval.out);
  assert.ok(
    noRemoval.lines.some((l) =>
      /^frontends\[staging\] REFUSED .*wt-frontends holds 2 nested \.git path\(s\) after the clean$/.test(
        l,
      ),
    ),
    noRemoval.out,
  );
  assert.equal(noRemoval.calls, "", "no Infisical call, no install, no step");
  noValueIn(noRemoval.out + noRemoval.log, "the refusal", [foreign]);
  // Without the removal and the check, the run passes with the nested .git still there: the test above fails.
  const r = run({
    target: "sites",
    dry: true,
    wrapperPath: mutant("no-nested-rm-no-check", [
      [NESTED_RM, "true"],
      [NESTED_CHECK, "true || die"],
    ]),
  });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(nestedGitLeft(), [
    "apps/academorix/landing/.git",
    "apps/academorix/console/.git",
  ]);
  assert.notDeepEqual(differencesFrom(sha1), []);
  // The real wrapper clears what the mutants left.
  assert.equal(run({ target: "sites", dry: true }).rc, 0);
  assert.deepEqual(nestedGitLeft(), []);
});

// A changed tracked file hidden behind skip-worktree, a deleted one behind skip-worktree and a changed one behind
// assume-unchanged.
function plantMarks() {
  const wt = WT();
  writeFileSync(
    join(wt, "apps/academorix/landing/wrangler.jsonc"),
    '{"planted": "skip-worktree"}\n',
  );
  git(wt, "update-index", "--skip-worktree", "apps/academorix/landing/wrangler.jsonc");
  rmSync(join(wt, "apps/academorix/docs/wrangler.jsonc"));
  git(wt, "update-index", "--skip-worktree", "apps/academorix/docs/wrangler.jsonc");
  writeFileSync(
    join(wt, "apps/academorix/console/wrangler.jsonc"),
    '{"planted": "assume-unchanged"}\n',
  );
  git(wt, "update-index", "--assume-unchanged", "apps/academorix/console/wrangler.jsonc");
  const marks = git(wt, "ls-files", "-v");
  assert.match(marks, /^S apps\/academorix\/landing\/wrangler\.jsonc$/m);
  assert.match(marks, /^S apps\/academorix\/docs\/wrangler\.jsonc$/m);
  assert.match(marks, /^h apps\/academorix\/console\/wrangler\.jsonc$/m);
}

test("skip-worktree and assume-unchanged marks are both cleared, run after run (one update-index call per mark)", () => {
  setup();
  assert.equal(run({ target: "sites", dry: true }).rc, 0);
  for (const sha of [sha2, sha1, sha1]) {
    plantMarks();
    const r = run({ sha, target: "sites", dry: true });
    assert.equal(r.rc, 0, r.out);
    assert.deepEqual(
      differencesFrom(sha),
      [],
      "no mark left, every tracked file exactly the sha's",
    );
    assert.ok(r.lines.includes(CHECKOUT_LINE("staging", sha)), r.out);
  }
  // Both options in one call (git clears only assume-unchanged then): the skip-worktree marks stay, the run is refused.
  plantMarks();
  const r = run({
    target: "all",
    wrapperPath: mutant("one-unmark-call", [
      [
        UNMARK_AU,
        '"${g[@]}" ls-files -z | "${g[@]}" update-index --no-assume-unchanged --no-skip-worktree -z --stdin ||',
      ],
      [UNMARK_SW, "true ||"],
    ]),
  });
  assert.equal(r.rc, 1, r.out);
  assert.ok(
    r.lines.some((l) =>
      /REFUSED .*wt-frontends has marked index entries after the checkout$/.test(l),
    ),
    r.out,
  );
  assert.equal(r.calls, "", "no Infisical call, no install, no step");
  // The real wrapper recovers the checkout on its next run, with no hand repair.
  const next = run({ target: "sites", dry: true });
  assert.equal(next.rc, 0, next.out);
  assert.deepEqual(differencesFrom(sha1), []);
});

test("a deploy checkout that links to a folder elsewhere is refused before anything touches that folder", () => {
  setup();
  // A clone of the hub outside the state folder, at sha1, with an ignored file and a changed tracked file of its own.
  const elsewhere = join(tmp, "elsewhere-clone");
  rmSync(elsewhere, { recursive: true, force: true });
  git(tmp, "clone", "--quiet", "--no-checkout", paths.hub, elsewhere);
  git(elsewhere, "checkout", "--quiet", "--detach", sha1);
  writeFileSync(
    join(elsewhere, "apps/academorix/landing/.env.production.local"),
    `NEXT_PUBLIC_GA_ID=${PLANTED_VALUE}\n`,
  );
  writeFileSync(join(elsewhere, "apps/academorix/landing/wrangler.jsonc"), '{"elsewhere": true}\n');
  const headBefore = git(elsewhere, "rev-parse", "HEAD");
  // A state folder whose wt-frontends is a link to that clone.
  const linked = join(tmp, "state-linked");
  rmSync(linked, { recursive: true, force: true });
  mkdirSync(linked);
  writeFileSync(join(linked, ".lock"), "");
  symlinkSync(elsewhere, join(linked, "wt-frontends"));
  const src = readFileSync(wrapper, "utf8");
  assert.equal(src.split(`STATE=${paths.state}\n`).length, 2);
  const forState = (text, name) => {
    const p = join(tmp, name);
    writeFileSync(p, text.replace(`STATE=${paths.state}\n`, `STATE=${linked}\n`));
    chmodSync(p, 0o755);
    return p;
  };
  const untouched = () =>
    existsSync(join(elsewhere, "apps/academorix/landing/.env.production.local")) &&
    readFileSync(join(elsewhere, "apps/academorix/landing/wrangler.jsonc"), "utf8") ===
      '{"elsewhere": true}\n' &&
    git(elsewhere, "rev-parse", "HEAD") === headBefore &&
    !existsSync(join(elsewhere, ".git", "FETCH_HEAD"));
  const refusal = new RegExp(
    `REFUSED refusing to clean '${realpathSync(elsewhere)}': not ${realpathSync(linked)}/wt-frontends$`,
  );

  const r = run({
    sha: sha2,
    target: "all",
    wrapperPath: forState(src, "wrapper-linked"),
    state: linked,
  });
  assert.equal(r.rc, 1, r.out);
  assert.ok(
    r.lines.some((l) => refusal.test(l)),
    r.out,
  );
  assert.equal(r.calls, "", "no Infisical call, no install, no step");
  assert.equal(untouched(), true, "no fetch, checkout or clean in the folder the link names");

  // Mutants: without the path check before the clone and fetch, the case guard of the clean still refuses and keeps
  // the planted file, but the folder was fetched and force-checked-out first; with the guard's refusal turned into a
  // clean as well, the planted file is gone. Both fail the test above.
  const early = [
    ['[ "$clean_target" = "$state_real/wt-frontends" ] ||\n      die', "true ||\n      die"],
    ['[ "$clean_target" = "$state_real/wt-frontends" ] ||\n    die', "true ||\n    die"],
  ];
  const noEarly = run({
    sha: sha2,
    target: "sites",
    dry: true,
    wrapperPath: forState(
      readFileSync(mutant("linked-no-early-check", early), "utf8"),
      "wrapper-linked-no-early",
    ),
    state: linked,
  });
  assert.equal(noEarly.rc, 1, noEarly.out);
  assert.ok(
    noEarly.lines.some((l) => refusal.test(l)),
    "the case guard of the clean refuses on its own",
  );
  assert.ok(
    existsSync(join(elsewhere, "apps/academorix/landing/.env.production.local")),
    "the case guard cleaned nothing",
  );
  assert.equal(
    untouched(),
    false,
    "without the early check the folder was fetched and checked out",
  );
  const cleanAnyway = run({
    sha: sha2,
    target: "sites",
    dry: true,
    wrapperPath: forState(
      readFileSync(
        mutant("linked-clean-anyway", [
          ...early,
          [
            `*) die "refusing to clean '\${clean_target}': not $state_real/wt-frontends" ;;`,
            '*) git -c "safe.directory=$HUB" -C "$clean_target" clean --quiet -ffdx ;;',
          ],
        ]),
        "utf8",
      ),
      "wrapper-linked-clean-anyway",
    ),
    state: linked,
  });
  assert.equal(
    existsSync(join(elsewhere, "apps/academorix/landing/.env.production.local")),
    false,
    cleanAnyway.out,
  );
});

test("the clean step as written: -ffdx with no exclusion, guarded by the exact checkout path, checked after", () => {
  const code = wrapperCode();
  assert.equal(code.split(CLEAN).length, 2, "one clean, with -ffdx");
  assert.doesNotMatch(
    code,
    /\bclean\b[^\n]*(\s-e\b|--exclude)/,
    "nothing is excluded from the clean",
  );
  assert.doesNotMatch(code, /\bclean --quiet -fd\b(?!x)/);
  assert.match(
    code,
    /"\$state_real"\/wt-frontends\) git -c "safe\.directory=\$HUB" -C "\$clean_target" clean --quiet -ffdx/,
  );
  assert.match(code, /status --porcelain --ignored=matching --untracked-files=all/);
  // One update-index call per mark (both options in one call clear only assume-unchanged).
  assert.equal(code.split(UNMARK_AU).length, 2);
  assert.equal(code.split(UNMARK_SW).length, 2);
  assert.doesNotMatch(
    code,
    /--no-assume-unchanged --no-skip-worktree|--no-skip-worktree --no-assume-unchanged/,
  );
  // Nested .git: removed only under the exact checkout path, and checked for after the clean.
  assert.match(code, /"\$state_real"\/wt-frontends\/\?\*\/\.git\) rm -rf -- "\$nested_git_path"/);
  assert.equal(code.split(NESTED_CHECK).length, 2);
  // Called by every path that checks out: the dry run, seed and the deploy targets; each before the keys are read.
  const lines = code.split("\n").map((l) => l.trim());
  assert.equal(lines.filter((l) => l === "checkout_sha").length, 3);
});

// --- real runs ----------------------------------------------------------------------------------------------------

test("staging edge: keys from Infisical, then bindings check, deploy, route check-only and the real route run", () => {
  setup();
  const r = run({ target: "edge" });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(r.lines, [
    `frontends[staging] plan ${sha1} target=edge secrets=infisical (UNTESTED LAUNCH, staging)`,
    CHECKOUT_LINE("staging"),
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
    CHECKOUT_LINE("prod"),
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
    CHECKOUT_LINE("staging"),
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
    CHECKOUT_LINE("prod"),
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
      assert.match(
        l,
        / adprod= consolead= path=/,
        `the production ad switch in the folder stays out: ${l}`,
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
    CHECKOUT_LINE("staging"),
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

// --- no ad name from the box path (console-no-pixel r2, ACA-2867; restored from 991bd5235b) ------------------------

// A NAME=(…) list of a script, as written.
const shellList = (text, name) => {
  const m = new RegExp(`^${name}=\\(([^)]*)\\)`, "m").exec(text);
  assert.ok(m, `${name} is defined`);
  return m[1].split(/\s+/).filter(Boolean);
};

test("the public build keys the wrapper takes are deploy-frontends.sh's VITE_* / NEXT_PUBLIC_* optional keys less every ad name", () => {
  const wrapperKeys = shellList(readFileSync(WRAPPER_SRC, "utf8"), "PUBLIC_KEYS");
  const scriptKeys = shellList(readFileSync(DEPLOY_SCRIPT, "utf8"), "OPTIONAL_KEYS");
  assert.deepEqual(
    wrapperKeys,
    scriptKeys.filter((k) => /^(VITE|NEXT_PUBLIC)_/.test(k) && !NEVER_FROM_BOX.includes(k)),
  );
  for (const k of NEVER_FROM_BOX) assert.ok(!wrapperKeys.includes(k), `PUBLIC_KEYS holds ${k}`);
  assert.ok(!wrapperKeys.includes("CRM_HANDOFF"));
});

test("the wrapper never names an ad name, and its allow-lists, exports and clean environments cannot carry one", () => {
  const src = readFileSync(WRAPPER_SRC, "utf8");
  // Not in the code and not in a comment: nothing in the box path reads, takes or passes one by name.
  for (const k of NEVER_FROM_BOX) assert.ok(!src.includes(k), `the wrapper names ${k}`);
  assert.doesNotMatch(
    src,
    /AD_PIXELS/,
    "nor any part of the switch's name a pattern could build it from",
  );
  const code = wrapperCode();
  // The names a target takes are fixed names plus PUBLIC_KEYS; nothing is taken by pattern.
  const lists = Array.from(code.matchAll(/^\s*(REQUIRED|OPTIONAL)=\(([^)]*)\)/gm));
  assert.equal(lists.length, 4, "REQUIRED and OPTIONAL, once per kind of target");
  for (const m of lists)
    for (const n of m[2].split(/\s+/).filter(Boolean))
      assert.match(n, /^([A-Z][A-Z0-9_]*|"\$\{PUBLIC_KEYS\[@\]\}")$/, `${m[1]} holds ${n}`);
  // A folder name is exported only once wanted() said this target takes it; the only other export is the box switch.
  const exported = Array.from(code.matchAll(/^\s*export\s+(\S+)/gm), (m) => m[1]);
  assert.deepEqual([...new Set(exported)].sort(), ['"${key?}"', "DEPLOY_SECRETS_IN_ENV=1"]);
  assert.match(code, /wanted "\$key" \|\| continue/);
  // Each empty-environment start passes fixed box names only, never a public build name.
  const starts = Array.from(code.matchAll(/\/usr\/bin\/env -i ([^\n]*)/g), (m) => m[1]);
  assert.equal(starts.length, 2, "the restart and the install");
  for (const s of starts) {
    const names = Array.from(s.matchAll(/(?:^|\s)([A-Z_][A-Z0-9_]*)=/g), (m) => m[1]);
    for (const n of names)
      assert.ok(
        ["FE_CLEAN", "FE_ENV", "HOME", "PATH", "LANG", "TZ", "CI"].includes(n),
        `env -i passes ${n}`,
      );
  }
  // The Infisical CLI is asked for exactly the box folder, never /ci (where CI's own keys live).
  assert.doesNotMatch(code, /--path=\/ci|infisical run/);
  // A caller's VITE_* / NEXT_PUBLIC_* name is dropped before the folder is read.
  assert.match(code, /case "\$exported" in VITE_\* \| NEXT_PUBLIC_\*\) unset "\$exported" ;; esac/);
  const load = code.slice(code.indexOf("load_secrets() {"));
  assert.ok(
    load.indexOf("VITE_* | NEXT_PUBLIC_*") < load.indexOf("read_identity"),
    "the caller's public names are dropped before the folder is read",
  );
});

test("production ad pixels switch on only through the landing's reviewed code, never through a value the deploy script sets", () => {
  // The approved path (G13, ACA-2109): apps/academorix/landing/src/functions/ad-pixels.function.ts reads no ad id at
  // all in production. Changing that is a reviewed code change there, never a build name handed over by the box.
  const gate = readFileSync(LANDING_AD_PIXELS, "utf8");
  assert.match(
    gate,
    /if \(env\.NODE_ENV === "production"\) return \{ offerAdvertising: false \};/,
    "the landing reads no ad id in production (if this changed, the box tests above must be reviewed with it)",
  );
  // deploy-frontends.sh never gives the switch a value; at most it lists the name once, for CI's own /ci keys.
  const script = readFileSync(DEPLOY_SCRIPT, "utf8");
  assert.doesNotMatch(
    script,
    new RegExp(`\\b${PROD_AD_SWITCH}=`),
    "deploy-frontends.sh sets the switch",
  );
  assert.ok(
    shellList(script, "OPTIONAL_KEYS").filter((k) => k === PROD_AD_SWITCH).length <= 1,
    "deploy-frontends.sh lists the switch at most once",
  );
});

test("no ad name comes from the box path: not from the folder, not from the caller, in either environment", () => {
  // Both folders hold every ad name (the switch as 'on'); the caller exports them as well, with and without FE_CLEAN
  // (which skips the empty-environment restart), beside an unlisted public name and a listed one.
  const adLines = [
    `${PROD_AD_SWITCH}='on'`,
    ...CONSOLE_AD_KEYS.map((k) => `${k}='fake-folder-console-ad-id'`),
  ];
  setup({
    vault: {
      staging: [...STAGING_VAULT.filter((l) => !l.startsWith(`${PROD_AD_SWITCH}=`)), ...adLines],
      prod: [...PROD_VAULT.filter((l) => !l.startsWith(`${PROD_AD_SWITCH}=`)), ...adLines],
    },
  });
  const noRestart = {
    FE_CLEAN: "1",
    PATH: `${paths.bin}:/usr/local/bin:/usr/bin:/bin`,
    HOME: paths.home,
  };
  const planted = {
    [PROD_AD_SWITCH]: "on",
    VITE_META_PIXEL_ID: "fake-caller-console-ad-id",
    VITE_FEATURE_FAKE: "on",
    VITE_SENTRY_DSN: "fake-caller-dsn",
  };
  for (const opts of [
    { target: "everything" },
    { env: "prod", target: "all" },
    { env: "prod", target: "edge" },
    { target: "everything", callerEnv: planted },
    { env: "prod", target: "all", callerEnv: planted },
    { target: "everything", callerEnv: { ...noRestart, ...planted } },
    { env: "prod", target: "all", callerEnv: { ...noRestart, ...planted } },
    { env: "prod", target: "edge", callerEnv: { ...noRestart, ...planted } },
  ]) {
    const what = JSON.stringify(opts);
    const r = run(opts);
    assert.equal(r.rc, 0, `${what}: ${r.out}`);
    const prod = opts.env === "prod";
    assert.ok(
      r.lines.includes(prod ? PROD_KEYS : STAGING_KEYS),
      `${what}: the keys taken, by name: ${r.out}`,
    );
    for (const l of r.lines)
      for (const k of NEVER_FROM_BOX)
        assert.ok(!l.includes(k), `${what}: the wrapper names ${k}: ${l}`);
    const steps = r.callEnv.split("\n").filter((l) => l && !l.startsWith("infisical "));
    assert.ok(steps.length > 1, `${what}: the install and at least one step ran`);
    for (const l of steps) {
      assert.match(l, / adprod= consolead= path=/, `${what}: an ad name reached a step: ${l}`);
      assert.match(
        l,
        / vitex= /,
        `${what}: an unlisted public name of the caller reached a step: ${l}`,
      );
      // A listed name holds the folder's value or nothing: production's folder has no Sentry DSN.
      if (prod)
        assert.match(
          l,
          / sentry= /,
          `${what}: the caller's Sentry DSN stood in for the folder's: ${l}`,
        );
    }
    assert.doesNotMatch(
      r.out + r.log + r.calls,
      /fake-caller-dsn|fake-caller-console-ad-id|fake-folder-console-ad-id/,
      what,
    );
  }
});

test("a caller-exported production ad switch never reaches the install or a build step, with and without FE_CLEAN", () => {
  // The folders hold no ad name at all here, so only the caller could hand the switch over: this proves the caller
  // drop itself (FE_CLEAN skips the empty-environment restart, which would otherwise have dropped it first).
  const noAds = (lines) => lines.filter((l) => !NEVER_FROM_BOX.some((k) => l.startsWith(`${k}=`)));
  setup({ vault: { staging: noAds(STAGING_VAULT), prod: noAds(PROD_VAULT) } });
  const noRestart = {
    FE_CLEAN: "1",
    PATH: `${paths.bin}:/usr/local/bin:/usr/bin:/bin`,
    HOME: paths.home,
  };
  for (const [env, target] of [
    ["staging", "everything"],
    ["prod", "all"],
    ["prod", "edge"],
  ])
    for (const callerEnv of [
      { [PROD_AD_SWITCH]: "on" },
      { ...noRestart, [PROD_AD_SWITCH]: "on" },
    ]) {
      const what = JSON.stringify({ env, target, callerEnv });
      const r = run({ env, target, callerEnv });
      assert.equal(r.rc, 0, `${what}: ${r.out}`);
      const stubs = r.callEnv.split("\n").filter((l) => l && !l.startsWith("infisical "));
      assert.ok(stubs.length > 1, `${what}: the install and at least one step ran`);
      assert.match(stubs[0], /^pnpm /, `${what}: the install ran first`);
      for (const l of stubs)
        assert.match(l, / adprod= /, `${what}: the caller's switch reached ${l}`);
      for (const l of r.lines)
        assert.ok(!l.includes(PROD_AD_SWITCH), `${what}: the wrapper names it: ${l}`);
    }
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
    CHECKOUT_LINE("prod"),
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
