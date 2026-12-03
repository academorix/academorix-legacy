// node --test packages/academorix/cli/__tests__/box/academorix-deploy.test.mjs  (deploy split, ACA-2928; Linux, like the deploy tool: needs flock,
// GNU stat and GNU date)
//
// Runs the box deploy tool against a throwaway hub, state folder, /etc folder and library folder (the tool's box
// constants are rewritten). The frontends wrapper it hands a front-end target to is a STUB that only records how it was
// started: nothing is checked out, built, read from Infisical or deployed, and no Encore or Cloudflare call is made.
// Only the front-end modes are run here (the backend modes need an Encore login and are never started).
// Proves the deploy split (owner yes "split", FIG-88, 30 Nov 2026):
//   - staging target frontends-only runs WITHOUT a backend deploy, still needs quickcheck-ok for that exact sha, warns
//     when the front ends are ahead of (or off the line of) the deployed backend and writes one AUDIT line;
//   - w2 (CTO ~20:45Z): it runs only when the API-compatibility gate passes against the inventory stored for the
//     backend the environment serves: a compatible front end is allowed; a new endpoint or a changed response shape
//     is refused, each named; a missing stored inventory, no recorded backend or no installed gate is refused (fail
//     closed); staging-autodeploy may use it when, and only when, the gate passes;
//   - production frontends-only is refused while its switch is off; with the switch on it needs the gate AND the
//     owner's approval marker (production without the marker is refused);
//   - store-api-inventory stores only the deployed backend's inventory;
//   - production edge-maintenance (the edge Worker alone) is unchanged from w1: the owner's GitHub Environment approval
//     marker, valid, fresh and used once; every other production front-end target stays locked to its backend version.
// w3 (owner "sort all cases", CTO ~20:55Z 30 Nov 2026): the gate in the other direction, before every BACKEND roll
// (run here with --dry-run: every gate, no rollout, no login):
//   - a backend removing an endpoint a deployed web front end calls is refused, naming the client and the call;
//   - a backend changing a response shape a recorded mobile version uses is refused, naming the version;
//   - an additive backend is allowed;
//   - a rollback across a migration applied since is refused (fix forward); production only warns until its switch;
//   - a front-end deploy that ships apps stores its web call list.
// The real gate (packages/academorix/cli/src/core/scripts/check/api-compat-gate.mjs) is installed in the library folder, as on box 1.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { makeCallList } from "../../src/core/scripts/check/api-compat-gate.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const TOOL_SRC = join(here, "../../src/core/scripts/box/academorix-deploy");
const GATE_SRC = join(here, "..", "..", "src", "core", "scripts", "check", "api-compat-gate.mjs");
const CLIENT_FILE = "packages/academorix/api/src/core/generated/academorix-client.ts";
const INVENTORY_FILE = "apps/e2e/src/__tests__/api/inventory.json";

// The API a fixture commit carries: its inventory and the generated client's CONTRACT_METHODS (calls).
const STR = { type: "string" };
const NUM = { type: "number" };
const ep = (endpoint, method, path, response) => ({
  service: "people",
  endpoint,
  kind: "typed",
  methods: [method],
  path,
  auth: true,
  expose: true,
  raw: false,
  tags: [],
  pathParams: [],
  fields: [],
  response,
});
const athlete = (nameType = STR) => ({
  type: "object",
  properties: { id: STR, name: nameType },
  required: ["id", "name"],
});
const GET_ATHLETE = ep("getAthlete", "GET", "/people/athlete", athlete());
const LIST = ep("listAthletes", "GET", "/people/athletes", {
  type: "object",
  properties: { count: NUM },
  required: ["count"],
});
const ARCHIVE = ep("archiveAthlete", "POST", "/people/athletes/archive", { type: "void" });
const api = (endpoints, calls = endpoints.map((e) => e.endpoint)) => ({
  inventory: `${JSON.stringify({ note: "fixture", total: endpoints.length, endpoints }, null, 1)}\n`,
  client: `// generated (fixture)\nexport const CONTRACT_METHODS = {\n${calls
    .map(
      (c) =>
        `  ${c}: { part: "PeopleApi", service: "people", endpoint: "GET /x", encore: ["people.${c}"], idempotent: false, resource: "people", sensitive: false },`,
    )
    .join("\n")}\n} as const;\n`,
});
const API_V1 = api([GET_ATHLETE, LIST]);
// v1 plus a new endpoint the front end calls (the backend has to go first).
const API_NEW_ENDPOINT = api([GET_ATHLETE, LIST, ARCHIVE]);
// v1 with getAthlete's response changed: name is a number in the front end's view.
const API_NEW_SHAPE = api([ep("getAthlete", "GET", "/people/athlete", athlete(NUM)), LIST]);
// v1 without listAthletes (a backend that removes an endpoint the clients call).
const API_DROP_LIST = api([GET_ATHLETE]);

let tmp;
let tool;
let paths;
const sha = {};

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

const REGION = (region) =>
  `export const SCAN_BUCKET_BY_ENV_NAME = {\n  "staging-aws": { bucket: "academorix-scan-staging-aws", region: "me-central-1" },\n  "production-aws": { bucket: "academorix-scan-prod-aws", region: "${region}" },\n};\n`;

before(() => {
  tmp = mkdtempSync(join(tmpdir(), "academorix-deploy-split-"));
  paths = {
    hub: join(tmp, "hub.git"),
    src: join(tmp, "src"),
    state: join(tmp, "state"),
    lib: join(tmp, "lib"),
    etc: join(tmp, "etc"),
    home: join(tmp, "home"),
    calls: join(tmp, "wrapper-calls.log"),
  };
  for (const d of [paths.src, paths.state, paths.lib, paths.etc, paths.home])
    mkdirSync(d, { recursive: true });

  // The fixture history (every commit carries API_V1 unless named):
  //   base ── one ── two          launch/staging-fe-test = one, launch/prod-test = two
  //     │      ├── newapi         API_NEW_ENDPOINT: launch/staging-newapi, launch/prod-newapi
  //     │      └── shape          API_NEW_SHAPE: launch/staging-shape
  //     ├── auto                  launch/staging-auto-<sha> (what staging-autodeploy rolls)
  //     ├── autobad               API_NEW_ENDPOINT on launch/staging-auto-<sha>
  //     ├── side                  the "backend on another line" case
  //     └── noregion              launch/prod-noregion: production-aws is not me-central-1
  const repo = paths.src;
  mkdirSync(join(repo, "services/platform/files/src/modules/files/actions"), { recursive: true });
  mkdirSync(join(repo, dirname(CLIENT_FILE)), { recursive: true });
  mkdirSync(join(repo, dirname(INVENTORY_FILE)), { recursive: true });
  const commit = (msg, region = "me-central-1", which = API_V1) => {
    writeFileSync(
      join(repo, "services/platform/files/src/modules/files/actions/scan.action.ts"),
      REGION(region),
    );
    writeFileSync(join(repo, CLIENT_FILE), which.client);
    writeFileSync(join(repo, INVENTORY_FILE), which.inventory);
    writeFileSync(join(repo, "marker.txt"), `${msg}\n`);
    git(repo, "add", "-A");
    git(repo, "commit", "--quiet", "--no-gpg-sign", "-m", msg);
    return git(repo, "rev-parse", "HEAD");
  };
  git(repo, "init", "--quiet", "--initial-branch=main");
  sha.base = commit("base");
  sha.one = commit("one");
  sha.two = commit("two");
  git(repo, "checkout", "--quiet", "-b", "newapi", sha.one);
  sha.newapi = commit("newapi", "me-central-1", API_NEW_ENDPOINT);
  git(repo, "checkout", "--quiet", "-b", "shape", sha.one);
  sha.shape = commit("shape", "me-central-1", API_NEW_SHAPE);
  git(repo, "checkout", "--quiet", "-b", "auto", sha.base);
  sha.auto = commit("auto");
  git(repo, "checkout", "--quiet", "-b", "autobad", sha.base);
  sha.autobad = commit("autobad", "me-central-1", API_NEW_ENDPOINT);
  git(repo, "checkout", "--quiet", "-b", "side", sha.base);
  sha.side = commit("side");
  git(repo, "checkout", "--quiet", "-b", "noregion", sha.base);
  sha.noregion = commit("noregion", "eu-west-1");
  // w3: `migrated` adds a migration on top of one; `droplist` removes listAthletes.
  git(repo, "checkout", "--quiet", "-b", "migrated", sha.one);
  mkdirSync(join(repo, "services/people/migrations"), { recursive: true });
  writeFileSync(
    join(repo, "services/people/migrations/2_archive.up.sql"),
    "ALTER TABLE x ADD y int;\n",
  );
  sha.migrated = commit("migrated");
  git(repo, "checkout", "--quiet", "-b", "droplist", sha.one);
  sha.droplist = commit("droplist", "me-central-1", API_DROP_LIST);
  git(tmp, "init", "--quiet", "--bare", paths.hub);
  for (const [ref, at] of [
    ["launch/staging-fe-test", sha.one],
    ["launch/prod-test", sha.two],
    [`launch/staging-auto-${sha.auto.slice(0, 10)}`, sha.auto],
    [`launch/staging-auto-${sha.autobad.slice(0, 10)}`, sha.autobad],
    ["launch/staging-newapi", sha.newapi],
    ["launch/prod-newapi", sha.newapi],
    ["launch/staging-shape", sha.shape],
    ["launch/side-test", sha.side],
    ["launch/prod-noregion", sha.noregion],
    ["launch/staging-droplist", sha.droplist],
    ["migrated", sha.migrated], // not a launch branch: a backend that was rolled, then its branch moved on
  ])
    git(repo, "push", "--quiet", paths.hub, `${at}:refs/heads/${ref}`);

  // The stub frontends wrapper: records FE_ENV and its arguments, nothing else.
  writeFileSync(
    join(paths.lib, "academorix-deploy-frontends"),
    `#!/usr/bin/env bash\nprintf 'FE_ENV=%s %s\\n' "\${FE_ENV:-unset}" "$*" >> ${paths.calls}\nexit 0\n`,
  );
  chmodSync(join(paths.lib, "academorix-deploy-frontends"), 0o755);
  // The installed API gate: the real one, a fixed copy next to the tool (as on box 1).
  writeFileSync(join(paths.lib, "api-compat-gate.mjs"), readFileSync(GATE_SRC, "utf8"));

  // The tool under test: only its box constants change.
  const src = readFileSync(TOOL_SRC, "utf8");
  const block = /# --- box constants[^\n]*\n[\s\S]*?# --- end of box constants ---\n/;
  assert.match(src, block, "the tool keeps its box constants block");
  const rewritten = src.replace(
    block,
    [
      `H=${paths.hub}`,
      `STATE=${paths.state}`,
      `LIB=${paths.lib}`,
      `ETC=${paths.etc}`,
      // No network in a test: the policy read (GET /config/bootstrap) is refused at once, so every recorded mobile
      // version is checked (the strict answer).
      "API_STAGING=https://127.0.0.1:1",
      "API_PRODUCTION=https://127.0.0.1:1",
      "",
    ].join("\n"),
  );
  assert.notEqual(rewritten, src);
  // Every box path the tool uses comes from the block: no code line names one of its own.
  assert.doesNotMatch(
    rewritten,
    /^(?!\s*#).*(\/work\/state|\/work\/git|\/usr\/local\/lib\/academorix-deploy|\/etc\/academorix-deploy)/m,
  );
  tool = join(tmp, "academorix-deploy");
  writeFileSync(tool, rewritten);
  chmodSync(tool, 0o755);
});

after(() => rmSync(tmp, { recursive: true, force: true }));

const LOG = () => join(paths.state, "deploy", "staging.log");
const T = "2026-11-30T20:00:00Z academorix-deploy";
// A deploy log holding successful backend rollouts: [sha, encoreEnv] pairs, in order.
function backends(...rolls) {
  mkdirSync(join(paths.state, "deploy"), { recursive: true });
  const lines = rolls.flatMap(([s, env]) => [
    `${T} ROLLOUT start ${s} -> ${env} (frontends test fixture)`,
    `${T} ROLLOUT end ${s} rc=0`,
  ]);
  writeFileSync(LOG(), lines.length ? `${lines.join("\n")}\n` : "");
}
// The API inventories stored at backend rollouts: [sha, encoreEnv] pairs (each the inventory of that commit).
const INV_DIR = () => join(paths.state, "deploy", "api-inventory");
function stored(...rolls) {
  rmSync(INV_DIR(), { recursive: true, force: true });
  for (const [s, env] of rolls) {
    mkdirSync(join(INV_DIR(), env), { recursive: true });
    writeFileSync(
      join(INV_DIR(), env, `${s}.json`),
      git(paths.src, "show", `${s}:${INVENTORY_FILE}`),
    );
  }
}
function quickcheck(...shas) {
  rmSync(join(paths.state, "quickcheck-ok"), { recursive: true, force: true });
  mkdirSync(join(paths.state, "quickcheck-ok"), { recursive: true });
  for (const s of shas)
    writeFileSync(join(paths.state, "quickcheck-ok", s), "quick checks passed (fixture)\n");
}
const APPROVAL_DIR = () => join(paths.state, "deploy-approvals", "production");
const isoAgo = (seconds) =>
  new Date(Date.now() - seconds * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
function approval({
  at = sha.two,
  fields = {},
  extra = [],
  mode = 0o644,
  text = null,
  target = "edge-maintenance",
} = {}) {
  rmSync(join(paths.state, "deploy-approvals"), { recursive: true, force: true });
  mkdirSync(APPROVAL_DIR(), { recursive: true });
  const f = join(APPROVAL_DIR(), `${at}.${target}`);
  const all = {
    environment: "production",
    target,
    sha: at,
    issue: "4242",
    approver: "owner-login",
    approved_at: isoAgo(600),
    ...fields,
  };
  const body =
    text ??
    `${Object.entries(all)
      .filter(([, v]) => v !== null)
      .map(([k, v]) => `${k}=${v}`)
      .concat(extra)
      .join("\n")}\n`;
  writeFileSync(f, body);
  chmodSync(f, mode);
  return f;
}
function approvers(text = "# PRODUCTION_APPROVERS\nOwner-Login\nsecond-approver\n") {
  rmSync(join(paths.etc, "production-approvers"), { force: true });
  if (text !== null) writeFileSync(join(paths.etc, "production-approvers"), text);
}
// The switch that turns production frontends-only on (w2): present or absent.
function prodFrontendsOnly(on) {
  rmSync(join(paths.etc, "production-frontends-only"), { force: true });
  if (on)
    writeFileSync(
      join(paths.etc, "production-frontends-only"),
      "on after staging verified the gate\n",
    );
}

// Runs the tool as `sudo -u academorix-deploy academorix-deploy <mode> <sha> <target> [--dry-run]` would.
// autodeployRunning: staging-autodeploy holds its lock (a background flock) while the tool runs.
function run(
  mode,
  at,
  target,
  { dry = false, autodeployRunning = false, sudoUser = "lukas" } = {},
) {
  writeFileSync(paths.calls, "");
  const logBefore = existsSync(LOG()) ? readFileSync(LOG(), "utf8") : "";
  const args = [mode, at, ...(target ? [target] : []), ...(dry ? ["--dry-run"] : [])];
  const autoLock = join(paths.state, "staging-autodeploy.lock");
  writeFileSync(autoLock, "");
  const script = autodeployRunning
    ? 'flock -x "$AUTOLOCK" sleep 1.5 & sleep 0.4; bash "$TOOL" "$@"; rc=$?; wait; exit $rc'
    : 'exec bash "$TOOL" "$@"';
  const r = spawnSync("bash", ["-c", script, "x", ...args], {
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      HOME: paths.home,
      LANG: "C.UTF-8",
      TOOL: tool,
      AUTOLOCK: autoLock,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      ...(sudoUser ? { SUDO_USER: sudoUser } : {}),
    },
  });
  const log = readFileSync(LOG(), "utf8");
  const added = log.slice(logBefore.length);
  const lines = added
    .split("\n")
    .map((l) => /^\d{4}-\d\d-\d\dT[\d:]+Z \S+ (.*)$/.exec(l))
    .filter(Boolean)
    .map((m) => m[1]);
  return {
    rc: r.status,
    out: r.stdout + r.stderr,
    lines,
    calls: readFileSync(paths.calls, "utf8"),
  };
}
function refused(r, re) {
  assert.equal(r.rc, 1, r.out);
  assert.ok(
    r.lines.some((l) => l.startsWith("REFUSED") && re.test(l)),
    `expected a REFUSED line matching ${re}:\n${r.lines.join("\n")}`,
  );
  assert.equal(r.calls, "", "nothing handed to the frontends wrapper");
}

// --- staging: frontends-only --------------------------------------------------------------------------------------

test("frontends-only is refused without quickcheck-ok for that exact sha", () => {
  backends([sha.base, "staging-aws"]);
  quickcheck(sha.two); // another sha's pass does not count
  refused(
    run("frontends-staging-launch", sha.one, "frontends-only"),
    /no quick-check pass recorded for/,
  );
  quickcheck();
  refused(
    run("frontends-staging-launch", sha.one, "frontends-only", { dry: true }),
    /no quick-check pass recorded for/,
  );
});

test("frontends-only is refused for production, before any other gate (even with a quick check and an approval)", () => {
  backends([sha.base, "production-aws"]);
  quickcheck(sha.two);
  approvers();
  approval({ at: sha.two, fields: { target: "frontends-only" } });
  for (const dry of [false, true]) {
    const r = run("frontends-production-launch", sha.two, "frontends-only", { dry });
    refused(
      r,
      /frontends-only is staging only: production front ends stay locked to their backend version/,
    );
    assert.equal(r.lines.length, 1, r.lines.join("\n"));
  }
});

test("frontends-only, staging: a compatible front end runs without a backend deploy, warns that it is ahead, writes one AUDIT line", () => {
  backends([sha.base, "staging-aws"], [sha.one, "production-aws"]); // production's rollouts never count for staging
  stored([sha.base, "staging-aws"]);
  quickcheck(sha.one);
  const r = run("frontends-staging-launch", sha.one, "frontends-only");
  assert.equal(r.rc, 0, r.out);
  assert.equal(r.calls, `FE_ENV=staging ${sha.one} frontends-only\n`);
  assert.match(
    r.lines[0],
    new RegExp(`^GATES OK frontends-staging-launch ${sha.one} \\(branch launch/staging-fe-test;`),
  );
  assert.ok(
    r.lines.includes(
      `FRONTENDS-ONLY WARNING front ends at ${sha.one} are ahead of the staging-aws backend ${sha.base} by 1 commits; screens may call API routes the backend does not serve yet`,
    ),
    r.lines.join("\n"),
  );
  assert.ok(
    r.lines.includes(
      `API GATE OK: all 2 API calls of the front ends at ${sha.one.slice(0, 10)} are served unchanged by the deployed API (2 endpoints)`,
    ),
    r.lines.join("\n"),
  );
  assert.ok(
    r.lines.includes(
      `API GATE OK frontends-only ${sha.one} may deploy without a backend deploy: staging-aws backend ${sha.base} serves every call`,
    ),
    r.lines.join("\n"),
  );
  const audit = r.lines.filter((l) => l.startsWith("AUDIT "));
  assert.deepEqual(audit, [
    `AUDIT deploy-split target=frontends-only env=staging-aws sha=${sha.one} by=lukas branch=launch/staging-fe-test backend=${sha.base} quickcheck=${join(paths.state, "quickcheck-ok", sha.one)} via=manual api_gate=ok`,
  ]);
  assert.ok(!r.lines.some((l) => l.startsWith("BACKEND OK")), "no backend-match claim");
  // The audit line carries the time and the user of every deploy log line.
  const raw = readFileSync(LOG(), "utf8")
    .split("\n")
    .find((l) => l.includes("AUDIT deploy-split target=frontends-only"));
  assert.match(raw, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ \S+ AUDIT /);
});

test("frontends-only: the warning names a matching backend or a backend on another line; the gate still runs", () => {
  quickcheck(sha.one);
  backends([sha.one, "staging-aws"]);
  stored([sha.one, "staging-aws"]);
  let r = run("frontends-staging-launch", sha.one, "frontends-only");
  assert.equal(r.rc, 0, r.out);
  assert.ok(
    r.lines.includes(`FRONTENDS-ONLY backend staging-aws is at ${sha.one} (no skew)`),
    r.lines.join("\n"),
  );
  assert.ok(!r.lines.some((l) => /WARNING/.test(l)));
  assert.ok(r.lines.some((l) => l.startsWith("API GATE OK frontends-only ")));

  backends([sha.side, "staging-aws"]);
  stored([sha.side, "staging-aws"]);
  r = run("frontends-staging-launch", sha.one, "frontends-only");
  assert.equal(r.rc, 0, r.out);
  assert.ok(
    r.lines.some((l) =>
      l.startsWith(
        `FRONTENDS-ONLY WARNING front ends at ${sha.one} are not a descendant of the staging-aws backend ${sha.side}`,
      ),
    ),
    r.lines.join("\n"),
  );
});

// --- w2: the API-compatibility gate --------------------------------------------------------------------------------

test("w2 gate: a front end calling a NEW endpoint is refused, naming method, path and endpoint", () => {
  backends([sha.one, "staging-aws"]);
  stored([sha.one, "staging-aws"]);
  quickcheck(sha.newapi);
  for (const dry of [false, true]) {
    const r = run("frontends-staging-launch", sha.newapi, "frontends-only", { dry });
    refused(
      r,
      /frontends-only: the API gate refused \S+ against the staging-aws backend \S+ \(rc=1; each call above\)/,
    );
    assert.ok(
      r.lines.includes(
        `API GATE REFUSED: 1 of the 3 API calls of the front ends at ${sha.newapi.slice(0, 10)} are missing or changed in the deployed API`,
      ),
      r.lines.join("\n"),
    );
    assert.ok(
      r.lines.includes(
        "API GATE   POST /people/athletes/archive (people.archiveAthlete): missing: the deployed API has no POST /people/athletes/archive",
      ),
      r.lines.join("\n"),
    );
    assert.ok(!r.lines.some((l) => l.startsWith("AUDIT ")), "no audit for a refused deploy");
  }
});

test("w2 gate: a changed response shape is refused, naming the endpoint and what differs", () => {
  backends([sha.one, "staging-aws"]);
  stored([sha.one, "staging-aws"]);
  quickcheck(sha.shape);
  const r = run("frontends-staging-launch", sha.shape, "frontends-only");
  refused(r, /the API gate refused/);
  assert.ok(
    r.lines.includes(
      "API GATE   GET /people/athlete (people.getAthlete): response.name: type string, the app expects number",
    ),
    r.lines.join("\n"),
  );
});

test("w2 gate fails closed: no stored inventory, no recorded backend, an unreadable inventory, no installed gate", () => {
  quickcheck(sha.one);
  backends([sha.base, "staging-aws"]);
  stored(); // the backend rolled before inventories were stored
  refused(
    run("frontends-staging-launch", sha.one, "frontends-only"),
    /frontends-only: no stored API inventory for the staging-aws backend [0-9a-f]{40} \(\S+\); refused \(fail closed\)/,
  );
  // An inventory stored for the right sha but another environment does not count.
  stored([sha.base, "production-aws"]);
  refused(run("frontends-staging-launch", sha.one, "frontends-only"), /no stored API inventory/);

  backends();
  stored([sha.base, "staging-aws"]);
  refused(
    run("frontends-staging-launch", sha.one, "frontends-only"),
    /frontends-only: no successful staging-aws backend rollout is recorded, so the API gate has no deployed backend to compare with \(fail closed\)/,
  );

  backends([sha.base, "staging-aws"]);
  mkdirSync(join(INV_DIR(), "staging-aws"), { recursive: true });
  writeFileSync(join(INV_DIR(), "staging-aws", `${sha.base}.json`), "{ not json");
  const garbled = run("frontends-staging-launch", sha.one, "frontends-only");
  refused(garbled, /the API gate refused \S+ against the staging-aws backend \S+ \(rc=2;/);
  assert.ok(
    garbled.lines.some((l) =>
      /^API GATE REFUSED \(cannot decide\): the deployed inventory .* is not JSON$/.test(l),
    ),
  );

  stored([sha.base, "staging-aws"]);
  const gate = join(paths.lib, "api-compat-gate.mjs");
  const keep = readFileSync(gate, "utf8");
  rmSync(gate);
  try {
    refused(
      run("frontends-staging-launch", sha.one, "frontends-only"),
      /the API gate is not installed \(\S+api-compat-gate\.mjs, a copy of packages\/academorix\/cli\/src\/core\/scripts\/check\/api-compat-gate\.mjs\); refused \(fail closed\)/,
    );
  } finally {
    writeFileSync(gate, keep);
  }
});

test("frontends-only: a dry run passes --dry-run on and still runs the gate and writes the warning and the audit line", () => {
  backends([sha.base, "staging-aws"]);
  stored([sha.base, "staging-aws"]);
  quickcheck(sha.one);
  const r = run("frontends-staging-launch", sha.one, "frontends-only", { dry: true });
  assert.equal(r.rc, 0, r.out);
  assert.equal(r.calls, `FE_ENV=staging ${sha.one} frontends-only --dry-run\n`);
  assert.ok(r.lines.some((l) => l.startsWith("API GATE OK frontends-only ")));
  assert.ok(r.lines.some((l) => l.startsWith("AUDIT deploy-split target=frontends-only")));
});

test("frontends-only: the audit names who sudo ran the tool for, sanitised; without sudo, the user itself", () => {
  backends([sha.base, "staging-aws"]);
  stored([sha.base, "staging-aws"]);
  quickcheck(sha.one);
  let r = run("frontends-staging-launch", sha.one, "frontends-only", {
    sudoUser: "idris; rm -rf /",
  });
  assert.equal(r.rc, 0, r.out);
  assert.ok(
    r.lines.some((l) => / by=idrisrm-rf /.test(l)),
    r.lines.join("\n"),
  );
  r = run("frontends-staging-launch", sha.one, "frontends-only", { sudoUser: "" });
  assert.equal(r.rc, 0, r.out);
  const me = spawnSync("id", ["-un"], { encoding: "utf8" }).stdout.trim();
  assert.ok(
    r.lines.some((l) => l.includes(` by=${me} `)),
    r.lines.join("\n"),
  );
});

// --- staging-autodeploy may use frontends-only when, and only when, the gate passes (w2) ---------------------------

test("autodeploy: frontends-only on its launch/staging-auto-* branch runs when the gate passes, audited via=autodeploy", () => {
  backends([sha.base, "staging-aws"]);
  stored([sha.base, "staging-aws"]);
  quickcheck(sha.auto);
  const r = run("frontends-staging-launch", sha.auto, "frontends-only", {
    autodeployRunning: true,
  });
  assert.equal(r.rc, 0, r.out);
  assert.equal(r.calls, `FE_ENV=staging ${sha.auto} frontends-only\n`);
  assert.ok(
    r.lines.some(
      (l) =>
        l.startsWith(`AUDIT deploy-split target=frontends-only env=staging-aws sha=${sha.auto} `) &&
        l.includes(` branch=launch/staging-auto-${sha.auto.slice(0, 10)} `) &&
        l.endsWith(" via=autodeploy api_gate=ok"),
    ),
    r.lines.join("\n"),
  );
});

test("autodeploy: frontends-only is refused when the gate fails (a new endpoint) or cannot decide (no inventory)", () => {
  backends([sha.base, "staging-aws"]);
  stored([sha.base, "staging-aws"]);
  quickcheck(sha.autobad, sha.auto);
  refused(
    run("frontends-staging-launch", sha.autobad, "frontends-only", { autodeployRunning: true }),
    /the API gate refused/,
  );
  stored();
  refused(
    run("frontends-staging-launch", sha.auto, "frontends-only", { autodeployRunning: true }),
    /no stored API inventory/,
  );
});

test("the autodeploy's own path is unchanged: all on a staging-auto branch needs, and passes with, a matching backend", () => {
  quickcheck(sha.auto);
  backends([sha.base, "staging-aws"]);
  stored([sha.base, "staging-aws"]);
  refused(
    run("frontends-staging-launch", sha.auto, "all", { autodeployRunning: true }),
    /backend for staging-aws is not at \S+ \(last rollout \S+ rc=0; last successful \S+\); run the backend first/,
  );
  backends([sha.auto, "staging-aws"]);
  const r = run("frontends-staging-launch", sha.auto, "all", { autodeployRunning: true });
  assert.equal(r.rc, 0, r.out);
  assert.ok(
    r.lines.includes(`BACKEND OK staging-aws last successful rollout = ${sha.auto}`),
    r.lines.join("\n"),
  );
  assert.equal(r.calls, `FE_ENV=staging ${sha.auto} all\n`);
  assert.ok(!r.lines.some((l) => /AUDIT|FRONTENDS-ONLY|API GATE/.test(l)));
});

// --- store-api-inventory: only the deployed backend's inventory ----------------------------------------------------

test("store-api-inventory stores the inventory of the environment's last successful rollout, and nothing else", () => {
  backends([sha.base, "staging-aws"], [sha.two, "production-aws"]);
  stored();
  let r = run("store-api-inventory", sha.base, "staging-aws");
  assert.equal(r.rc, 0, r.out);
  const f = join(INV_DIR(), "staging-aws", `${sha.base}.json`);
  assert.equal(readFileSync(f, "utf8"), API_V1.inventory);
  assert.ok(
    r.lines.some((l) =>
      new RegExp(
        `^API INVENTORY stored env=staging-aws sha=${sha.base} endpoints=2 sha256=[0-9a-f]{64}$`,
      ).test(l),
    ),
    r.lines.join("\n"),
  );
  assert.equal(statSync(f).mode & 0o777, 0o600);
  // Another sha (not what staging serves), another environment's backend, a bad environment: refused.
  refused(
    run("store-api-inventory", sha.one, "staging-aws"),
    /store-api-inventory: \S+ is not the last successful staging-aws backend rollout .* \(that is [0-9a-f]{40}\)/,
  );
  refused(
    run("store-api-inventory", sha.two, "staging-aws"),
    /is not the last successful staging-aws/,
  );
  refused(
    run("store-api-inventory", sha.two, "prod"),
    /store-api-inventory <sha> <staging-aws\|production-aws>/,
  );
  // A dry run stores nothing.
  r = run("store-api-inventory", sha.two, "production-aws", { dry: true });
  assert.equal(r.rc, 0, r.out);
  assert.ok(!existsSync(join(INV_DIR(), "production-aws", `${sha.two}.json`)));
  r = run("store-api-inventory", sha.two, "production-aws");
  assert.equal(r.rc, 0, r.out);
  assert.ok(existsSync(join(INV_DIR(), "production-aws", `${sha.two}.json`)));
});

test("every other staging front-end target keeps the backend match", () => {
  backends([sha.base, "staging-aws"]);
  quickcheck(sha.one);
  for (const target of ["all", "sites", "edge", "everything", "seed"])
    refused(run("frontends-staging-launch", sha.one, target), /backend for staging-aws is not at/);
});

test("edge-maintenance is refused on staging", () => {
  backends([sha.base, "staging-aws"]);
  quickcheck(sha.one);
  refused(
    run("frontends-staging-launch", sha.one, "edge-maintenance"),
    /edge-maintenance is production only/,
  );
});

// --- production: edge-maintenance ---------------------------------------------------------------------------------

test("edge-maintenance is refused without the owner's approval marker", () => {
  backends([sha.base, "production-aws"]);
  quickcheck(sha.two);
  approvers();
  rmSync(join(paths.state, "deploy-approvals"), { recursive: true, force: true });
  for (const dry of [false, true])
    refused(
      run("frontends-production-launch", sha.two, "edge-maintenance", { dry }),
      /edge-maintenance needs the owner's GitHub Environment approval marker \S+\.edge-maintenance .*none found/,
    );
  // A marker for another sha does not count.
  approval({ at: sha.one });
  refused(run("frontends-production-launch", sha.two, "edge-maintenance"), /none found/);
});

test("edge-maintenance with a valid approval: the edge alone, no backend match, the approval consumed once, audited", () => {
  backends([sha.base, "production-aws"]);
  quickcheck(sha.two);
  approvers();
  approval({ fields: { issue: "777" } });
  const r = run("frontends-production-launch", sha.two, "edge-maintenance");
  assert.equal(r.rc, 0, r.out);
  assert.equal(r.calls, `FE_ENV=prod ${sha.two} edge-maintenance\n`);
  assert.ok(
    r.lines.includes("PRODUCTION region check: production-aws = me-central-1 (UAE) OK"),
    r.lines.join("\n"),
  );
  assert.ok(
    r.lines.some((l) =>
      new RegExp(
        `^EDGE-MAINTENANCE APPROVAL consumed issue=#777 approver=owner-login approved_at=\\S+ sha=${sha.two}$`,
      ).test(l),
    ),
    r.lines.join("\n"),
  );
  assert.ok(
    r.lines.includes(
      `AUDIT deploy-split target=edge-maintenance env=production-aws sha=${sha.two} by=lukas branch=launch/prod-test backend=${sha.base} worker=academorix-edge`,
    ),
    r.lines.join("\n"),
  );
  assert.ok(!r.lines.some((l) => l.startsWith("BACKEND OK")));
  // One /approve deploys once.
  refused(
    run("frontends-production-launch", sha.two, "edge-maintenance"),
    /approval issue #777 was already used for an edge-maintenance deploy; one \/approve deploys once/,
  );
});

test("edge-maintenance: a dry run checks the approval and consumes nothing", () => {
  backends([sha.base, "production-aws"]);
  quickcheck(sha.two);
  approvers();
  approval({ fields: { issue: "778" } });
  let r = run("frontends-production-launch", sha.two, "edge-maintenance", { dry: true });
  assert.equal(r.rc, 0, r.out);
  assert.equal(r.calls, `FE_ENV=prod ${sha.two} edge-maintenance --dry-run\n`);
  assert.ok(
    r.lines.some((l) =>
      /^EDGE-MAINTENANCE APPROVAL ok issue=#778 .*\(dry run: not consumed\)$/.test(l),
    ),
    r.lines.join("\n"),
  );
  r = run("frontends-production-launch", sha.two, "edge-maintenance");
  assert.equal(r.rc, 0, r.out);
  assert.ok(r.lines.some((l) => l.startsWith("EDGE-MAINTENANCE APPROVAL consumed issue=#778 ")));
});

test("edge-maintenance: a wrong, stale, open or malformed approval marker is refused", () => {
  backends([sha.base, "production-aws"]);
  quickcheck(sha.two);
  approvers();
  let issue = 900;
  const bad = (opts, re) => {
    issue += 1;
    approval({ ...opts, fields: { issue: String(issue), ...opts.fields } });
    refused(run("frontends-production-launch", sha.two, "edge-maintenance"), re);
  };
  bad({ fields: { environment: "staging" } }, /environment is 'staging', not production/);
  bad({ fields: { target: "all" } }, /target is 'all', not edge-maintenance/);
  bad({ fields: { sha: sha.one } }, /sha is '[0-9a-f]{40}', not [0-9a-f]{40}/);
  bad({ fields: { issue: "0" } }, /issue '0' is not an issue number/);
  bad({ fields: { approver: "someone-else" } }, /someone-else is not a production approver/);
  bad({ fields: { approver: "bad/login" } }, /approver 'bad\/login' is not a GitHub login/);
  bad(
    { fields: { approved_at: isoAgo(7 * 3600) } },
    /is older than 6 hours; ask for a new \/approve/,
  );
  bad({ fields: { approved_at: isoAgo(-3600) } }, /is in the future/);
  bad(
    { fields: { approved_at: "yesterday" } },
    /approved_at 'yesterday' is not YYYY-MM-DDTHH:MM:SSZ/,
  );
  bad({ fields: { approver: null } }, /approver '' is not a GitHub login/);
  bad({ extra: ["note=please"] }, /unknown key 'note'/);
  bad({ extra: ["issue=1"] }, /names issue twice/);
  bad({ extra: ["this is not a key value line"] }, /line \d+ is not key=value/);
  bad({ mode: 0o666 }, /is writable by other users \(mode 666\)/);
  bad({ mode: 0o664 }, /is writable by other users \(mode 664\)/);
  // A symlink to a valid marker is not a marker.
  const real = approval({ at: sha.one, fields: { sha: sha.two, issue: "999" } });
  symlinkSync(real, join(APPROVAL_DIR(), `${sha.two}.edge-maintenance`));
  refused(run("frontends-production-launch", sha.two, "edge-maintenance"), /is not a regular file/);
});

test("edge-maintenance: no approver list refuses (fail closed); the list is case-blind and ignores comments", () => {
  backends([sha.base, "production-aws"]);
  quickcheck(sha.two);
  approvers(null);
  approval({ fields: { issue: "1001" } });
  refused(
    run("frontends-production-launch", sha.two, "edge-maintenance"),
    /no production approver list/,
  );
  approvers("# owner-login (commented out)\n");
  refused(
    run("frontends-production-launch", sha.two, "edge-maintenance"),
    /owner-login is not a production approver/,
  );
  approvers("  OWNER-LOGIN   # the owner\n");
  assert.equal(run("frontends-production-launch", sha.two, "edge-maintenance").rc, 0);
});

test("edge-maintenance keeps every other production gate: launch tip, quick check, UAE region", () => {
  backends([sha.base, "production-aws"]);
  approvers();
  quickcheck();
  approval({ fields: { issue: "1101" } });
  refused(
    run("frontends-production-launch", sha.two, "edge-maintenance"),
    /no quick-check pass recorded/,
  );
  quickcheck(sha.two, sha.base, sha.noregion);
  approval({ at: sha.base, fields: { issue: "1102" } });
  refused(
    run("frontends-production-launch", sha.base, "edge-maintenance"),
    /is not the tip of any hub branch launch\/\*/,
  );
  approval({ at: sha.noregion, fields: { issue: "1103" } });
  refused(
    run("frontends-production-launch", sha.noregion, "edge-maintenance"),
    /production-aws region at \S+ is 'eu-west-1', not me-central-1/,
  );
});

test("every other production front end stays locked to its backend version, approval marker or not", () => {
  backends([sha.base, "production-aws"], [sha.two, "staging-aws"]); // staging's rollout never counts for production
  quickcheck(sha.two);
  approvers();
  for (const target of ["all", "sites", "edge"]) {
    approval({ fields: { issue: "1201", target: "edge-maintenance" } });
    refused(
      run("frontends-production-launch", sha.two, target),
      /backend for production-aws is not at \S+ \(last rollout \S+ rc=0; last successful \S+\); run the backend first/,
    );
  }
  // ... and they still run once the backend is at the sha (unchanged behaviour).
  backends([sha.two, "production-aws"]);
  const r = run("frontends-production-launch", sha.two, "edge");
  assert.equal(r.rc, 0, r.out);
  assert.ok(r.lines.includes(`BACKEND OK production-aws last successful rollout = ${sha.two}`));
  assert.equal(r.calls, `FE_ENV=prod ${sha.two} edge\n`);
});

// --- production frontends-only (w2): off by default; on, it needs the gate AND the owner's approval marker ----------

test("production frontends-only stays refused while its switch is off, whatever else is in place", () => {
  backends([sha.base, "production-aws"]);
  stored([sha.base, "production-aws"]);
  quickcheck(sha.two);
  approvers();
  approval({ target: "frontends-only", fields: { issue: "1300" } });
  prodFrontendsOnly(false);
  const r = run("frontends-production-launch", sha.two, "frontends-only");
  refused(
    r,
    /frontends-only is staging only: .*production frontends-only is off: \S+production-frontends-only is absent/,
  );
  assert.equal(r.lines.length, 1, r.lines.join("\n"));
});

test("production frontends-only, switch on: refused without the owner's approval marker (even with a passing gate)", () => {
  backends([sha.base, "production-aws"]);
  stored([sha.base, "production-aws"]);
  quickcheck(sha.two);
  approvers();
  prodFrontendsOnly(true);
  try {
    rmSync(join(paths.state, "deploy-approvals"), { recursive: true, force: true });
    for (const dry of [false, true]) {
      const r = run("frontends-production-launch", sha.two, "frontends-only", { dry });
      refused(
        r,
        /frontends-only needs the owner's GitHub Environment approval marker \S+\.frontends-only .*none found/,
      );
      assert.ok(
        r.lines.some((l) => l.startsWith("API GATE OK frontends-only ")),
        "the gate ran first",
      );
    }
    // An edge-maintenance approval for the same sha is not a frontends-only approval.
    approval({ fields: { issue: "1301" } });
    refused(
      run("frontends-production-launch", sha.two, "frontends-only"),
      /\.frontends-only .*none found/,
    );
    approval({ target: "frontends-only", fields: { issue: "1302", target: "edge-maintenance" } });
    refused(
      run("frontends-production-launch", sha.two, "frontends-only"),
      /target is 'edge-maintenance', not frontends-only/,
    );
  } finally {
    prodFrontendsOnly(false);
  }
});

test("production frontends-only, switch on: an incompatible front end is refused by the gate and the approval is not used", () => {
  backends([sha.one, "production-aws"]);
  stored([sha.one, "production-aws"]);
  quickcheck(sha.newapi);
  approvers();
  prodFrontendsOnly(true);
  try {
    approval({ at: sha.newapi, target: "frontends-only", fields: { issue: "1310" } });
    const r = run("frontends-production-launch", sha.newapi, "frontends-only");
    refused(r, /the API gate refused \S+ against the production-aws backend/);
    assert.ok(
      r.lines.some((l) => l.includes("(people.archiveAthlete): missing")),
      r.lines.join("\n"),
    );
    assert.ok(!r.lines.some((l) => /APPROVAL consumed/.test(l)), "the approval is not used up");
    // No stored production inventory: refused (fail closed).
    stored();
    refused(
      run("frontends-production-launch", sha.newapi, "frontends-only"),
      /no stored API inventory/,
    );
  } finally {
    prodFrontendsOnly(false);
  }
});

test("production frontends-only, switch on: gate + approval run all and sites, the approval used once, audited", () => {
  backends([sha.base, "production-aws"]);
  stored([sha.base, "production-aws"]);
  quickcheck(sha.two);
  approvers();
  prodFrontendsOnly(true);
  try {
    approval({ target: "frontends-only", fields: { issue: "1320" } });
    const r = run("frontends-production-launch", sha.two, "frontends-only");
    assert.equal(r.rc, 0, r.out);
    assert.equal(r.calls, `FE_ENV=prod ${sha.two} frontends-only\n`);
    assert.ok(r.lines.includes("PRODUCTION region check: production-aws = me-central-1 (UAE) OK"));
    const order = [
      "API GATE OK frontends-only",
      "FRONTENDS-ONLY APPROVAL consumed issue=#1320 ",
      "AUDIT ",
    ];
    const at = order.map((p) => r.lines.findIndex((l) => l.startsWith(p)));
    assert.ok(
      at.every((n, k) => n >= 0 && (k === 0 || n > at[k - 1])),
      r.lines.join("\n"),
    );
    assert.ok(
      r.lines.includes(
        `AUDIT deploy-split target=frontends-only env=production-aws sha=${sha.two} by=lukas branch=launch/prod-test backend=${sha.base} quickcheck=${join(paths.state, "quickcheck-ok", sha.two)} api_gate=ok approval=#1320`,
      ),
      r.lines.join("\n"),
    );
    assert.ok(!r.lines.some((l) => l.startsWith("BACKEND OK")));
    // One /approve deploys once, across both split targets.
    refused(
      run("frontends-production-launch", sha.two, "frontends-only"),
      /approval issue #1320 was already used for a frontends-only deploy; one \/approve deploys once/,
    );
    approval({ fields: { issue: "1320" } });
    refused(
      run("frontends-production-launch", sha.two, "edge-maintenance"),
      /approval issue #1320 was already used for a frontends-only deploy/,
    );
  } finally {
    prodFrontendsOnly(false);
  }
});

test("edge-maintenance is unchanged by w2: no API gate, no inventory needed", () => {
  backends([sha.base, "production-aws"]);
  stored();
  quickcheck(sha.newapi);
  approvers();
  approval({ at: sha.newapi, fields: { issue: "1330" } });
  const r = run("frontends-production-launch", sha.newapi, "edge-maintenance");
  assert.equal(r.rc, 0, r.out);
  assert.equal(r.calls, `FE_ENV=prod ${sha.newapi} edge-maintenance\n`);
  assert.ok(!r.lines.some((l) => l.startsWith("API GATE")), r.lines.join("\n"));
});

test("a frontends mode without a target still never falls through to a backend rollout", () => {
  backends();
  refused(
    run("frontends-staging-launch", sha.one, ""),
    /needs a target \(.*frontends-only\|edge-maintenance\)/,
  );
});

// --- w3: the backend gates (a backend against every deployed client; rollbacks) ------------------------------------

const CALLS_DIR = () => join(paths.state, "deploy", "client-calls");
// Web front ends deployed by the frontends wrapper, as its lines in the deploy log say: [sha, step, rc] runs, in order.
function webDeployed(fe, ...runs) {
  const lines = runs.flatMap(([s, step, rc]) => [
    `${T} frontends[${fe}] plan ${s} target=all secrets=infisical (fixture)`,
    `${T} frontends[${fe}] ${step} rc=${rc}`,
  ]);
  writeFileSync(LOG(), `${readFileSync(LOG(), "utf8")}${lines.join("\n")}\n`);
}
// A mobile version's call list as academorix-mobile-build records it: the client and inventory at sha `at`.
function mobileRecorded(env, version, at) {
  const d = join(CALLS_DIR(), env, "mobile", version);
  mkdirSync(d, { recursive: true });
  const list = makeCallList({
    clientText: git(paths.src, "show", `${at}:${CLIENT_FILE}`),
    inventory: JSON.parse(git(paths.src, "show", `${at}:${INVENTORY_FILE}`)),
    client: "mobile",
    version,
    sha: at,
  });
  writeFileSync(join(d, `${at}.json`), JSON.stringify(list));
}
function prodBackendGate(on) {
  rmSync(join(paths.etc, "production-backend-gate"), { force: true });
  if (on)
    writeFileSync(join(paths.etc, "production-backend-gate"), "on after staging verified it\n");
}
const backendRun = (mode, at) => run(mode, at, null, { dry: true });

test("w3: a backend removing an endpoint a deployed web front end calls is refused, naming the client and the call", () => {
  rmSync(CALLS_DIR(), { recursive: true, force: true });
  backends([sha.one, "staging-aws"]);
  webDeployed("staging", [sha.one, "all", 0], [sha.one, "sites", 0]);
  quickcheck(sha.droplist);
  const r = backendRun("staging-launch", sha.droplist);
  refused(r, /the backend gate refused .* for staging-aws \(rc=1; each client and call above\)/);
  assert.ok(
    r.lines.includes(
      `BACKEND GATE   web (${sha.one.slice(0, 10)}): GET /people/athletes (people.listAthletes): missing: the deployed API has no GET /people/athletes`,
    ),
    r.lines.join("\n"),
  );
  assert.ok(!r.lines.some((l) => l.startsWith("DRY-RUN: would roll out")), "no rollout planned");
  // The deployed front ends' call list was made from the hub and stored for next time.
  assert.ok(existsSync(join(CALLS_DIR(), "staging-aws", "web", `${sha.one}.json`)));
});

test("w3: a backend changing a response shape a recorded mobile version uses is refused, naming the version", () => {
  rmSync(CALLS_DIR(), { recursive: true, force: true });
  backends([sha.one, "staging-aws"]);
  mobileRecorded("staging-aws", "1.2.0", sha.one);
  quickcheck(sha.shape);
  const r = backendRun("staging-launch", sha.shape);
  refused(r, /the backend gate refused/);
  assert.ok(
    r.lines.some((l) =>
      l.startsWith("BACKEND GATE NOTE: the supported mobile versions are unknown"),
    ),
    r.lines.join("\n"),
  );
  assert.ok(
    r.lines.includes(
      `BACKEND GATE   mobile 1.2.0 (${sha.one.slice(0, 10)}): GET /people/athlete (people.getAthlete): response.name: type number, the app expects string`,
    ),
    r.lines.join("\n"),
  );
});

test("w3: an additive backend is allowed (web and mobile clients kept); the dry run goes on to the rollout plan", () => {
  rmSync(CALLS_DIR(), { recursive: true, force: true });
  backends([sha.one, "staging-aws"]);
  webDeployed("staging", [sha.one, "all", 0]);
  mobileRecorded("staging-aws", "1.2.0", sha.one);
  quickcheck(sha.newapi);
  const r = backendRun("staging-launch", sha.newapi);
  assert.equal(r.rc, 0, r.out);
  assert.ok(
    r.lines.includes(
      `ROLLBACK GUARD OK ${sha.newapi} has every migration of the staging-aws backend ${sha.one}`,
    ),
    r.lines.join("\n"),
  );
  assert.ok(
    r.lines.some((l) =>
      /^BACKEND GATE OK: the staging-aws backend at \S+ serves every call of the 2 deployed client\(s\) unchanged/.test(
        l,
      ),
    ),
    r.lines.join("\n"),
  );
  assert.ok(
    r.lines.includes(
      `BACKEND GATE OK ${sha.newapi} keeps every call of the clients deployed on staging-aws`,
    ),
  );
  assert.ok(
    r.lines.some((l) =>
      l.startsWith(`DRY-RUN: would roll out ${sha.newapi} to Encore staging-aws`),
    ),
  );
});

test("w3: the deployed web set is each app step's last rc=0 sha plus any failed run since", () => {
  rmSync(CALLS_DIR(), { recursive: true, force: true });
  backends([sha.one, "staging-aws"]);
  // sites failed at droplist after succeeding at one: both may be live, so both are checked.
  webDeployed("staging", [sha.one, "all", 0], [sha.one, "sites", 0], [sha.droplist, "sites", 1]);
  quickcheck(sha.newapi);
  let r = backendRun("staging-launch", sha.newapi);
  assert.equal(r.rc, 0, r.out);
  assert.ok(
    r.lines.some((l) => /serves every call of the 2 deployed client\(s\)/.test(l)),
    r.lines.join("\n"),
  );
  // A later rc=0 run of sites replaces both.
  webDeployed("staging", [sha.newapi, "sites", 0]);
  r = backendRun("staging-launch", sha.newapi);
  assert.equal(r.rc, 0, r.out);
  assert.ok(
    r.lines.some((l) => /serves every call of the 2 deployed client\(s\)/.test(l)),
    r.lines.join("\n"),
  );
  // Production front ends never count for staging.
  backends([sha.one, "staging-aws"]);
  webDeployed("prod", [sha.one, "all", 0]);
  r = backendRun("staging-launch", sha.newapi);
  assert.equal(r.rc, 0, r.out);
  assert.ok(
    r.lines.some((l) => l.startsWith("BACKEND GATE OK: no deployed client is recorded")),
    r.lines.join("\n"),
  );
});

test("w3: a rollback across a migration applied since is refused (fix forward); a roll without one passes", () => {
  rmSync(CALLS_DIR(), { recursive: true, force: true });
  backends([sha.migrated, "staging-aws"]);
  quickcheck(sha.one);
  const r = backendRun("staging-launch", sha.one);
  refused(
    r,
    new RegExp(
      `${sha.one} is a rollback from the staging-aws backend ${sha.migrated} across 1 migration\\(s\\) applied since, which ${sha.one} lacks \\(migrations only go forward: fix forward instead\\): services/people/migrations/2_archive.up.sql`,
    ),
  );
  // A roll to another line that lacks the migration is refused the same way.
  quickcheck(sha.side);
  backends([sha.migrated, "staging-aws"]);
  refused(
    backendRun("staging-launch", sha.side),
    /is a roll to another line from the staging-aws backend/,
  );
  // A deployed backend the hub does not have: cannot be told, refused (fail closed).
  backends(["f".repeat(40), "staging-aws"]);
  refused(
    backendRun("staging-launch", sha.side),
    /is not in the hub, so whether .* drops a migration it applied cannot be told \(fail closed\)/,
  );
  // Rolling back to a sha that has every applied migration is not refused by the guard.
  backends([sha.two, "staging-aws"]);
  quickcheck(sha.one);
  const ok = backendRun("staging-launch", sha.one);
  assert.equal(ok.rc, 0, ok.out);
  assert.ok(
    ok.lines.includes(
      `ROLLBACK GUARD OK ${sha.one} has every migration of the staging-aws backend ${sha.two}`,
    ),
  );
});

test("w3 production: the backend gates warn while their switch is off and refuse once it is on", () => {
  rmSync(CALLS_DIR(), { recursive: true, force: true });
  backends([sha.migrated, "production-aws"]);
  quickcheck(sha.two);
  prodBackendGate(false);
  let r = backendRun("production-launch", sha.two);
  assert.equal(r.rc, 0, r.out);
  assert.ok(
    r.lines.some((l) =>
      l.startsWith(
        `BACKEND GATE WARNING (advisory: production enforcement is off until ${join(paths.etc, "production-backend-gate")} exists; the roll goes on) would refuse: ${sha.two} is a roll to another line from the production-aws backend ${sha.migrated}`,
      ),
    ),
    r.lines.join("\n"),
  );
  assert.ok(
    r.lines.some((l) =>
      l.startsWith(`DRY-RUN: would roll out ${sha.two} to Encore production-aws`),
    ),
  );
  prodBackendGate(true);
  r = backendRun("production-launch", sha.two);
  refused(r, /is a roll to another line from the production-aws backend/);
  prodBackendGate(false);
});

test("w3: no installed gate refuses a staging backend roll (fail closed); a front-end deploy stores its web call list", () => {
  rmSync(CALLS_DIR(), { recursive: true, force: true });
  backends([sha.one, "staging-aws"]);
  quickcheck(sha.newapi);
  const gate = join(paths.lib, "api-compat-gate.mjs");
  const saved = readFileSync(gate, "utf8");
  rmSync(gate);
  try {
    refused(
      backendRun("staging-launch", sha.newapi),
      /the API gate is not installed .* so the deployed clients cannot be checked \(fail closed\)/,
    );
  } finally {
    writeFileSync(gate, saved);
  }
  stored([sha.one, "staging-aws"]);
  quickcheck(sha.one);
  const r = run("frontends-staging-launch", sha.one, "frontends-only");
  assert.equal(r.rc, 0, r.out);
  const f = join(CALLS_DIR(), "staging-aws", "web", `${sha.one}.json`);
  assert.ok(
    r.lines.includes(`CLIENT CALLS stored env=staging-aws client=web sha=${sha.one} file=${f}`),
    r.lines.join("\n"),
  );
  const list = JSON.parse(readFileSync(f, "utf8"));
  assert.equal(list.client, "web");
  assert.equal(list.sha, sha.one);
  assert.deepEqual(
    list.calls.map((c) => c.endpoint),
    ["getAthlete", "listAthletes"],
  );
});
