// Tests for the Encore test selection (encore-affected.mjs) over a small fixture repository:
//
//   people (academy/people)      getAthlete ← athletes.ts ← core.ts; topic athleteChanged (events.ts)
//   commerce (money/commerce)    checkout, calls people.getAthlete            1 call from people
//   reports (insights/reports)   summary, calls commerce.checkout             2 calls from people
//   audit (platform/audit)       auditTrail, calls reports.summary            3 calls from people
//   safety (care/safety)         subscribes to people's athleteChanged
//   feed (insights/feed)         a test importing people's topic module
//   quiet (platform/quiet)       a service without tests
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  changedFiles,
  isOddPath,
  verifyScope,
  writeGithubOutputs,
} from "../../src/core/scripts/ci/changed-files.script.mjs";
import {
  ALWAYS,
  AUTH_HANDLER,
  backendPackageDirs,
  clientCalls,
  endpointsDeclared,
  foundationReason,
  FULL_SHARDS,
  HOSTED_RUNNER,
  HOSTED_SHARDS,
  MAX_CALL_HOPS,
  MAX_SERVICE_JOBS,
  MIN_SERVICE_MS,
  OWN_SERVICE_READERS,
  READS,
  readsRepo,
  scanRepo,
  SEPARATE,
  selectEncoreTests,
  SELF_HOSTED_SHARDS,
  serviceGroupOf,
  serviceMatrix,
  serviceOfFactory,
  servicePlan,
  shardMatrix,
  shardPlan,
  SHARD_TARGET_MS,
  SMALL_SERVICES,
  SMOKE_TEST,
  subscriptionTopics,
  testMatrix,
} from "../../src/core/scripts/ci/encore-affected.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const json = (v) => `${JSON.stringify(v, null, 2)}\n`;
const service = (name) =>
  `import { Service } from "encore.dev/service";\nexport default new Service("${name}");\n`;

const FIXTURE = {
  "services/package.json": json({
    name: "@x/backend",
    dependencies: { "@x/kit": "workspace:^", "left-pad": "1.0.0" },
  }),
  "services/encore.app": json({ id: "" }),
  "services/endpoints.json": json({}),
  "packages/figentra/kit/package.json": json({
    name: "@x/kit",
    dependencies: { "@x/core": "workspace:^" },
  }),
  "packages/figentra/kit/src/index.ts": "export const kit = 1;\n",
  "packages/figentra/core/package.json": json({ name: "@x/core" }),
  "packages/figentra/core/src/index.ts": "export const core = 1;\n",
  "packages/platform/web-ui/package.json": json({ name: "@x/web-ui" }),
  "packages/platform/web-ui/src/index.ts": "export const ui = 1;\n",
  "apps/academorix/landing/package.json": json({
    name: "@x/web",
    dependencies: { "@x/web-ui": "workspace:^" },
  }),

  "services/platform/service-kit/errors.ts": "export class AppError extends Error {}\n",
  "services/platform/service-kit/errors.test.ts": 'import { AppError } from "./errors";\n',

  "services/academy/people/encore.service.ts": service("people"),
  "services/academy/people/src/modules/athletes/services/core.ts":
    "export const normalise = (s: string) => s.trim();\n",
  "services/academy/people/src/modules/athletes/actions/athletes.ts":
    'import { api } from "encore.dev/api";\nimport { normalise } from "../services/core";\nimport { AppError } from "#lib/errors";\n' +
    "export const getAthlete = api({}, async () => ({ name: normalise(' a ') }));\n" +
    "export const listAthletes = api<{}, {}>({}, async () => ({}));\n",
  "services/academy/people/src/infra/topics.ts":
    'import { Topic } from "encore.dev/pubsub";\nexport const athleteChanged = new Topic("athlete-changed", {});\n',
  "services/academy/people/migrations/1_init.up.sql": "CREATE TABLE athletes (id text);\n",
  "services/academy/people/src/modules/athletes/__tests__/athletes.test.ts":
    'import { people } from "~encore/clients";\npeople.getAthlete();\n',
  "services/academy/people/README.md": "# people\n",

  "services/money/commerce/encore.service.ts": service("commerce"),
  "services/money/commerce/cart.ts":
    'import { api } from "encore.dev/api";\nimport {\n  people,\n  type identity,\n} from "~encore/clients";\n' +
    "export const checkout = api({}, async () => { await people.getAthlete(); return {}; });\n",
  "services/money/commerce/cart.test.ts":
    'import { commerce as c } from "~encore/clients";\nawait c.checkout();\n',
  "services/money/commerce/cart-unit.test.ts": 'import "./cart.ts";\n',
  "services/money/commerce/other.test.ts": 'import { x } from "./other";\n',
  "services/money/commerce/gone-user.test.ts": 'import { gone } from "./gone";\n',

  "services/insights/reports/encore.service.ts": service("reports"),
  "services/insights/reports/summary.ts":
    'import { api } from "encore.dev/api";\nimport { commerce } from "~encore/clients";\n' +
    "export const summary = api({}, async () => commerce.checkout());\n",
  "services/insights/reports/summary.test.ts":
    'import { reports } from "~encore/clients";\nreports.summary();\n',

  "services/platform/audit/encore.service.ts": service("audit"),
  "services/platform/audit/trail.ts":
    'import { api } from "encore.dev/api";\nimport { reports } from "~encore/clients";\n' +
    "export const auditTrail = api({}, async () => reports.summary());\n",
  "services/platform/audit/trail.test.ts":
    'import { audit } from "~encore/clients";\naudit.auditTrail();\n',

  "services/care/safety/encore.service.ts": service("safety"),
  "services/care/safety/subscriptions.ts":
    'import { Subscription } from "encore.dev/pubsub";\nimport { athleteChanged as changed } from "../../academy/people/src/infra/topics";\n' +
    'export const _ = new Subscription(changed, "safety-athlete", { handler: async () => {} });\n',
  "services/care/safety/login.test.ts": "export {};\n",

  "services/insights/feed/encore.service.ts": service("feed"),
  "services/insights/feed/flow.test.ts":
    'import { athleteChanged } from "../../academy/people/src/infra/topics";\n',

  "services/platform/quiet/encore.service.ts": service("quiet"),
  "services/platform/quiet/api.ts":
    'import { api } from "encore.dev/api";\nexport const ping = api({}, async () => ({}));\n',
};

function fixtureRepo() {
  const dir = mkdtempSync(join(tmpdir(), "encore-affected-"));
  for (const [name, body] of Object.entries(FIXTURE)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}

const dir = fixtureRepo();
const repo = scanRepo(dir);
const select = (changed, opts) => selectEncoreTests(changed, repo, opts);

test("the fixture's graph: tests, services, endpoints, callers, subscribers", () => {
  assert.equal(repo.tests.length, 10);
  assert.equal(repo.nameOfService.get("money/commerce"), "commerce");
  assert.deepEqual(repo.endpoints.get("academy/people/src/modules/athletes/actions/athletes.ts"), [
    "getAthlete",
    "listAthletes",
  ]);
  assert.deepEqual([...repo.callers.get("people.getAthlete")].sort(), [
    "academy/people/src/modules/athletes/__tests__/athletes.test.ts",
    "money/commerce/cart.ts",
  ]);
  assert.deepEqual(
    [...repo.subscribers.get("care/safety/subscriptions.ts")],
    ["academy/people/src/infra/topics"],
  );
});

test("a changed shared lib file runs the full suite", () => {
  const s = select(["services/platform/service-kit/errors.ts"]);
  assert.equal(s.mode, "full");
  assert.match(s.reason, /services\/platform\/service-kit\/errors\.ts \(shared backend code\)/);
  assert.deepEqual(s.files, []);
  assert.deepEqual(shardPlan(s, {}), { shards: FULL_SHARDS, minutes: 0 });
});

test("foundations run the full suite: lockfile, the app's config, test runner, CI, backend packages", () => {
  for (const path of [
    "pnpm-lock.yaml",
    "package.json",
    "services/encore.app",
    "services/package.json",
    "services/scripts/test-weights.json",
    ".github/workflows/backend.yml",
    ".github/actions/setup/action.yml",
    "packages/academorix/cli/src/core/scripts/ci/encore-affected.script.mjs",
    "packages/figentra/kit/src/index.ts",
    // reached only through @x/kit's own dependencies
    "packages/figentra/core/src/index.ts",
  ])
    assert.equal(select([path]).mode, "full", path);
});

test("a package the backend doesn't import, docs and notes run nothing", () => {
  for (const changed of [
    ["packages/platform/web-ui/src/index.ts", "apps/academorix/landing/page.tsx"],
    ["apps/academorix/docs/src/internal/adr/0001.md", ".github/workflows/ci.yml"],
    ["services/academy/people/README.md", "services/endpoints.json"],
    ["packages/figentra/kit/src/index.test.ts", "packages/figentra/kit/README.md"],
  ]) {
    const s = select(changed);
    assert.equal(s.mode, "none", changed.join(" "));
    assert.equal(shardPlan(s, {}).shards, 0);
  }
});

test("backend packages: the backend's workspace dependencies and theirs, nothing else", () => {
  assert.deepEqual(backendPackageDirs(dir), ["packages/figentra/core", "packages/figentra/kit"]);
});

test("a changed service runs its own tests, its importers and its callers up to two calls deep", () => {
  const s = select(["services/academy/people/src/modules/athletes/services/core.ts"]);
  assert.equal(s.mode, "affected");
  assert.deepEqual(s.services, ["academy/people"]);
  assert.deepEqual(s.files, [
    // the changed service's own tests
    "academy/people/src/modules/athletes/__tests__/athletes.test.ts",
    // imports cart.ts, which calls people.getAthlete (core.ts → athletes.ts → getAthlete): 1 call
    "money/commerce/cart-unit.test.ts",
    // calls commerce.checkout, whose code calls people.getAthlete: 2 calls
    "money/commerce/cart.test.ts",
  ]);
  // reports.summary → commerce.checkout → people.getAthlete is 3 calls deep: the full gate's.
  assert.ok(!s.files.includes("insights/reports/summary.test.ts"));
  assert.equal(MAX_CALL_HOPS, 2);
});

test("without a depth limit the calls are followed to the end", () => {
  const s = select(["services/academy/people/src/modules/athletes/services/core.ts"], {
    maxHops: Infinity,
  });
  assert.ok(s.files.includes("insights/reports/summary.test.ts"));
  assert.ok(s.files.includes("platform/audit/trail.test.ts"));
  assert.ok(!s.files.includes("money/commerce/other.test.ts"));
});

test("a changed migration affects every endpoint of its service", () => {
  const s = select(["services/academy/people/migrations/1_init.up.sql"]);
  // listAthletes isn't called by anyone and getAthlete is: the callers of either run.
  assert.ok(s.files.includes("money/commerce/cart-unit.test.ts"));
  assert.ok(s.files.includes("academy/people/src/modules/athletes/__tests__/athletes.test.ts"));
});

test("a changed test file runs alone; a deleted one runs nothing", () => {
  assert.deepEqual(
    select(["services/money/commerce/other.test.ts"]).files.includes(
      "money/commerce/other.test.ts",
    ),
    true,
  );
  const gone = select(["services/insights/reports/deleted.test.ts"]);
  assert.ok(!gone.files.includes("insights/reports/deleted.test.ts"));
});

test("a deleted source file still reaches the tests importing it", () => {
  const s = select(["services/money/commerce/gone.ts"]);
  assert.ok(s.files.includes("money/commerce/gone-user.test.ts"));
});

test("a changed subscriber runs the tests that import its topic", () => {
  const s = select(["services/care/safety/subscriptions.ts"]);
  assert.deepEqual(s.files, ["care/safety/login.test.ts", "insights/feed/flow.test.ts"]);
});

test("backend code no test reaches still runs one small test: the app must build", () => {
  const s = select(["services/platform/quiet/api.ts"]);
  assert.equal(s.mode, "affected");
  assert.deepEqual(s.files, [SMOKE_TEST]);
  assert.equal(shardPlan(s, {}).shards, 1);
});

test("shards: one per SHARD_TARGET_MS of measured time, at least one, at most the file count and FULL_SHARDS", () => {
  const min = 60_000;
  const plan = (files, weights) => shardPlan({ mode: "affected", files }, weights);
  assert.equal(plan(["a", "b"], { a: 1 * min, b: 1 * min }).shards, 1);
  // 18 minutes → 4 shards, but never more shards than files.
  assert.equal(plan(["a", "b", "c"], { a: 6 * min, b: 6 * min, c: 6 * min }).shards, 3);
  assert.equal(plan(["a", "b", "c", "d"], { a: 6 * min, b: 6 * min, c: 6 * min, d: 1 }).shards, 4);
  assert.equal(plan(["a"], { a: 60 * min }).shards, 1);
  const many = Array.from({ length: 100 }, (_, i) => `f${i}`);
  assert.equal(plan(many, Object.fromEntries(many.map((f) => [f, 10 * min]))).shards, FULL_SHARDS);
  // An unknown file counts as the median weight.
  assert.equal(plan(["new", "a"], { a: SHARD_TARGET_MS, b: SHARD_TARGET_MS }).shards, 2);
});

test("client calls: aliases, multi-line and type imports, no visible call, namespaces", () => {
  assert.deepEqual(
    [
      ...clientCalls(
        'import { people as p, type tenancy } from "~encore/clients";\np.getAthlete();\nawait p?.list();',
      ),
    ].sort(),
    ["people.getAthlete", "people.list", "tenancy.*"],
  );
  assert.deepEqual([...clientCalls('import * as clients from "~encore/clients";')], ["*"]);
  assert.deepEqual([...clientCalls('const c = await import("~encore/clients");')], ["*"]);
  assert.deepEqual([...clientCalls('import { people } from "./people";\npeople.x();')], []);
});

test("endpoints and subscriptions are read from the source", () => {
  assert.deepEqual(
    endpointsDeclared(
      "export const a = api({}, f);\nexport const b = api.raw({}, f);\nexport const c: X = api<A, B>({}, f);\nexport const d = other();",
    ),
    ["a", "b", "c"],
  );
  assert.deepEqual(
    [
      ...subscriptionTopics(
        "care/safety/subs.ts",
        'import * as ev from "../../academy/people/src/infra/topics";\nimport { local } from "./local";\nnew Subscription(ev.x, "a", {});\nnew Subscription<T>(local, "b", {});\nnew Subscription(inFile, "c", {});',
      ),
    ].sort(),
    ["academy/people/src/infra/topics", "care/safety/local", "care/safety/subs"],
  );
});

/** GITHUB_OUTPUT's `name<<delimiter` blocks → { name: value }. */
function readOutputs(file) {
  const out = {};
  const lines = readFileSync(file, "utf8").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = /^([\w-]+)<<(\S+)$/.exec(lines[i]);
    if (!m) continue;
    const value = [];
    while (lines[++i] !== m[2]) value.push(lines[i]);
    out[m[1]] = value.join("\n");
  }
  return out;
}

const cli = (args, env = {}) =>
  execFileSync(
    process.execPath,
    [join(here, "../../src/core/scripts/ci/encore-affected.script.mjs"), "--repo", dir, ...args],
    {
      env: { ...process.env, ...env },
      encoding: "utf8",
    },
  );

test("the CLI writes the step outputs backend.yml reads, as heredoc blocks", (t) => {
  const out = join(dir, "github-output");
  const summary = join(dir, "step-summary");
  const changed = join(dir, "changed.txt");
  writeFileSync(out, "");
  writeFileSync(changed, "services/academy/people/src/modules/athletes/services/core.ts\n");
  const env = { GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: summary, ENCORE_SELF_RUNNER: "" };
  // Measured minutes (services/scripts/test-weights.json) for the per-service rows below; removed again at the end.
  const weightsFile = join(dir, "services/scripts/test-weights.json");
  mkdirSync(dirname(weightsFile), { recursive: true });
  writeFileSync(
    weightsFile,
    json({
      files: {
        "money/commerce/cart-unit.test.ts": 90_000,
        "money/commerce/cart.test.ts": 90_000,
        "academy/people/src/modules/athletes/__tests__/athletes.test.ts": 120_000,
      },
    }),
  );
  t.after(() => rmSync(weightsFile, { force: true }));
  cli(["--changed-from", changed, "--github-output"], env);
  const outputs = readOutputs(out);
  assert.equal(outputs.mode, "affected");
  assert.equal(
    outputs.files,
    "academy/people/src/modules/athletes/__tests__/athletes.test.ts money/commerce/cart-unit.test.ts money/commerce/cart.test.ts",
  );
  // ACA-2356 step 3: one job per service the selection reaches (two here), heaviest first.
  assert.equal(outputs.shards, "2");
  assert.deepEqual(JSON.parse(outputs.matrix), {
    include: [
      {
        shard: 1,
        runner: HOSTED_RUNNER,
        service: "money/commerce",
        label: "money/commerce",
        part: "1/1",
        files: "money/commerce/cart-unit.test.ts money/commerce/cart.test.ts",
      },
      {
        shard: 2,
        runner: HOSTED_RUNNER,
        service: "academy/people",
        label: "academy/people",
        part: "1/1",
        files: "academy/people/src/modules/athletes/__tests__/athletes.test.ts",
      },
    ],
  });
  assert.match(readFileSync(summary, "utf8"), /3 affected files/);
  assert.match(readFileSync(summary, "utf8"), /2 job\(s\), one per service/);
  assert.match(readFileSync(summary, "utf8"), /- money\/commerce: 2 file\(s\)/);

  // With our runner label every per-service job runs on it (none goes to a GitHub-hosted runner).
  writeFileSync(out, "");
  cli(["--changed-from", changed, "--github-output"], {
    ...env,
    ENCORE_SELF_RUNNER: "academorix-ci",
  });
  assert.ok(JSON.parse(readOutputs(out).matrix).include.every((r) => r.runner === "academorix-ci"));

  writeFileSync(out, "");
  cli(["--full", "pull request into main", "--github-output"], {
    ...env,
    ENCORE_SELF_RUNNER: "academorix-ci",
  });
  const full = readOutputs(out);
  assert.equal(full.mode, "full");
  assert.equal(full.files, "");
  assert.equal(full.shards, String(FULL_SHARDS));
  assert.deepEqual(
    JSON.parse(full.matrix).include.map((r) => r.shard),
    Array.from({ length: FULL_SHARDS }, (_, i) => i + 1),
  );
});

test("ACA-2112: the full suite is one wave on our 7 runners plus 2 shards on GitHub-hosted ubuntu-latest", () => {
  assert.equal(SELF_HOSTED_SHARDS, 7);
  assert.equal(HOSTED_SHARDS, 2);
  assert.equal(FULL_SHARDS, 9);
  assert.equal(HOSTED_RUNNER, "ubuntu-latest");
  const { include } = shardMatrix(FULL_SHARDS, "academorix-ci");
  assert.deepEqual(
    include.map((r) => r.runner),
    [...Array(7).fill("academorix-ci"), "ubuntu-latest", "ubuntu-latest"],
  );
  // An affected run of few shards stays on our runners; past 7 the rest go hosted.
  assert.deepEqual(shardMatrix(2, "academorix-ci").include, [
    { shard: 1, runner: "academorix-ci" },
    { shard: 2, runner: "academorix-ci" },
  ]);
  // No runner variable: everything hosted (as backend.yml's own fallback).
  assert.ok(shardMatrix(FULL_SHARDS, "").include.every((r) => r.runner === "ubuntu-latest"));
  assert.ok(shardMatrix(3, undefined).include.every((r) => r.runner === "ubuntu-latest"));
  assert.deepEqual(shardMatrix(0, "academorix-ci"), { include: [] });
});

test("CI trim t5: ENCORE_SELF_HOSTED_ONLY puts every shard and service row on our runners, never GitHub-hosted", () => {
  const only = { selfHostedOnly: true };
  assert.deepEqual(
    shardMatrix(FULL_SHARDS, "academorix-ci", only).include.map((r) => r.runner),
    Array(FULL_SHARDS).fill("academorix-ci"),
  );
  // No runner variable: the label stays empty (the job fails at start) instead of falling back to ubuntu-latest.
  assert.ok(shardMatrix(FULL_SHARDS, "", only).include.every((r) => r.runner === ""));
  assert.ok(shardMatrix(3, undefined, only).include.every((r) => r.runner === ""));
  const rows = [
    { service: "lib", files: ["lib/a.test.ts"], part: "1/1" },
    { service: "academy/people", files: ["academy/people/a.test.ts"], part: "1/1" },
  ];
  assert.deepEqual(
    serviceMatrix(rows, "academorix-ci", only).include.map((r) => r.runner),
    ["academorix-ci", "academorix-ci"],
  );
  assert.ok(serviceMatrix(rows, "", only).include.every((r) => r.runner === ""));
  const serviceOf = (rel) => rel.split("/").slice(0, 2).join("/");
  const full = testMatrix({ mode: "full", files: [] }, {}, serviceOf, "academorix-ci", only);
  assert.ok(full.matrix.include.every((r) => r.runner === "academorix-ci"));
  // Without the option the ACA-2112 split is unchanged (the test above).
  assert.equal(shardMatrix(FULL_SHARDS, "academorix-ci").include.at(-1).runner, HOSTED_RUNNER);
});

test("ACA-2356: an affected selection runs one job per service, read from the services tree", () => {
  const serviceOf = serviceOfFactory(join(dir, "services"));
  // The nearest encore.service.ts names the service; a file outside every service groups by its top folder.
  assert.equal(serviceGroupOf("money/commerce/cart.test.ts", serviceOf), "money/commerce");
  assert.equal(serviceGroupOf("lib/errors.test.ts", serviceOf), "lib");
  // the shared code of the services has no encore.service.ts: its tests group as one unit, not under "platform"
  assert.equal(
    serviceGroupOf("platform/service-kit/__tests__/errors.test.ts", serviceOf),
    "platform/service-kit",
  );
  // A service added to the tree is picked up with no list to edit.
  const tree = mkdtempSync(join(tmpdir(), "encore-services-"));
  mkdirSync(join(tree, "services/platform/fresh"), { recursive: true });
  assert.equal(
    serviceGroupOf("platform/fresh/a.test.ts", serviceOfFactory(join(tree, "services"))),
    "platform",
  );
  writeFileSync(join(tree, "services/platform/fresh/encore.service.ts"), service("fresh"));
  assert.equal(
    serviceGroupOf("platform/fresh/a.test.ts", serviceOfFactory(join(tree, "services"))),
    "platform/fresh",
  );

  const files = [
    "academy/people/src/modules/athletes/__tests__/athletes.test.ts",
    "care/safety/login.test.ts",
    "lib/errors.test.ts",
    "money/commerce/cart-unit.test.ts",
    "money/commerce/cart.test.ts",
    "platform/audit/trail.test.ts",
  ];
  const min = 60_000;
  assert.equal(MIN_SERVICE_MS, min);
  const rows = servicePlan(
    files,
    {
      "money/commerce/cart.test.ts": 7 * min,
      "money/commerce/cart-unit.test.ts": 4 * min,
      "academy/people/src/modules/athletes/__tests__/athletes.test.ts": 2 * min,
      "lib/errors.test.ts": 1 * min,
      // Two services under a minute each (the code-base scans): one shared row.
      "care/safety/login.test.ts": 12_000,
      "platform/audit/trail.test.ts": 6_000,
    },
    serviceOf,
  );
  // commerce (11 min) is past SHARD_TARGET_MS: three parts by time, but at most one part per file, so two.
  assert.equal(SHARD_TARGET_MS, 5 * min);
  assert.deepEqual(
    rows.map((r) => [r.service, r.part, r.files.join(" ")]),
    [
      ["money/commerce", "1/2", "money/commerce/cart-unit.test.ts money/commerce/cart.test.ts"],
      ["money/commerce", "2/2", "money/commerce/cart-unit.test.ts money/commerce/cart.test.ts"],
      ["academy/people", "1/1", "academy/people/src/modules/athletes/__tests__/athletes.test.ts"],
      ["lib", "1/1", "lib/errors.test.ts"],
      [SMALL_SERVICES, "1/1", "care/safety/login.test.ts platform/audit/trail.test.ts"],
    ],
  );
  // Every file is in exactly one service's rows.
  assert.deepEqual([...new Set(rows.flatMap((r) => r.files))].sort(), files);
  const { include } = serviceMatrix(rows, "academorix-ci");
  assert.deepEqual(
    include.map((r) => [r.shard, r.runner, r.label, r.part]),
    [
      [1, "academorix-ci", "money/commerce 1/2", "1/2"],
      [2, "academorix-ci", "money/commerce 2/2", "2/2"],
      [3, "academorix-ci", "academy/people", "1/1"],
      [4, "academorix-ci", "lib", "1/1"],
      [5, "academorix-ci", SMALL_SERVICES, "1/1"],
    ],
  );
  // One small service alone keeps its own name.
  assert.deepEqual(
    servicePlan(["lib/errors.test.ts"], {}, serviceOf).map((r) => [r.service, r.part]),
    [["lib", "1/1"]],
  );
});

test("ACA-2356: past MAX_SERVICE_JOBS jobs, or for the full suite, the duration shards run instead", () => {
  // Never more jobs than the duration planner's own maximum.
  assert.equal(MAX_SERVICE_JOBS, FULL_SHARDS);
  const serviceOf = (rel) => rel.split("/").slice(0, 2).join("/");
  const many = Array.from({ length: MAX_SERVICE_JOBS + 1 }, (_, i) => `area/s${i}/a.test.ts`);
  // Two minutes each: every service a row of its own.
  const weights = Object.fromEntries(many.map((f) => [f, 120_000]));
  const wide = testMatrix({ mode: "affected", files: many }, weights, serviceOf, "academorix-ci");
  assert.equal(wide.split, "duration");
  assert.deepEqual(wide.matrix, shardMatrix(wide.shards, "academorix-ci"));
  const fits = testMatrix(
    { mode: "affected", files: many.slice(0, MAX_SERVICE_JOBS) },
    weights,
    serviceOf,
    "academorix-ci",
  );
  assert.equal(fits.split, "service");
  assert.equal(fits.shards, MAX_SERVICE_JOBS);
  assert.equal(fits.matrix.include.length, MAX_SERVICE_JOBS);
  const full = testMatrix({ mode: "full", files: [] }, {}, serviceOf, "academorix-ci");
  assert.equal(full.split, "duration");
  assert.equal(full.shards, FULL_SHARDS);
  assert.deepEqual(full.matrix, shardMatrix(FULL_SHARDS, "academorix-ci"));
  const none = testMatrix({ mode: "none", files: [] }, {}, serviceOf, "academorix-ci");
  assert.equal(none.shards, 0);
  assert.deepEqual(none.matrix, { include: [] });
});

test("a pull request into main runs the full suite for anything but notes (H1)", () => {
  const changed = join(dir, "changed.txt");
  const gate = (...paths) => {
    writeFileSync(changed, `${paths.join("\n")}\n`);
    return JSON.parse(cli(["--changed-from", changed, "--full-unless-notes", "into main"]));
  };
  // Data tests read at run time, which no import reveals: still the full suite.
  for (const path of [
    "packages/figentra/i18n/assets/lang/en.json",
    "apps/academorix/docs/src/internal/domain-connect/academorix.com.custom-domain.json",
    "apps/academorix/mobile/src/app/index.tsx",
    "packages/academorix/cli/src/core/scripts/check/guard-queries.script.mjs",
    "services/academy/people/src/modules/athletes/services/core.ts",
  ]) {
    const plan = gate(path, "docs/notes.md");
    assert.equal(plan.mode, "full", path);
    assert.equal(plan.shards, FULL_SHARDS, path);
  }
  assert.equal(gate("docs/notes.md", "services/academy/people/AGENTS.md").mode, "none");
  // A note whose name git would quote is not trusted as a note.
  assert.equal(gate("docs/café.md").mode, "full");
});

test("paths git would quote, or with spaces, run the full suite (M1)", () => {
  for (const path of ["services/academy/people/café.ts", "services/a b.ts", 'services/x"y.ts'])
    assert.equal(select([path]).mode, "full", path);
  assert.equal(isOddPath("services/academy/people/src/modules/athletes/services/core.ts"), false);
  assert.equal(isOddPath("apps/academorix/landing/src/app/[slug]/page.tsx"), false);
  assert.equal(isOddPath("services/é.ts"), true);
  assert.equal(isOddPath("services/a\nb.ts"), true);
});

test("changed files come back as stored: non-ASCII and newlines, never quoted (M1)", () => {
  const repoDir = mkdtempSync(join(tmpdir(), "changed-files-"));
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: repoDir,
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "t",
        GIT_AUTHOR_EMAIL: "t@example.invalid",
        GIT_COMMITTER_NAME: "t",
        GIT_COMMITTER_EMAIL: "t@example.invalid",
      },
    }).trim();
  git("init", "-q", "-b", "main");
  writeFileSync(join(repoDir, "a.txt"), "a\n");
  git("add", "-A");
  git("commit", "-q", "--no-verify", "-m", "a");
  mkdirSync(join(repoDir, "services"), { recursive: true });
  const names = ["services/café.ts", "services/new\nline.ts", "services/plain.ts"];
  for (const n of names) writeFileSync(join(repoDir, n), "x\n");
  git("add", "-A");
  git("commit", "-q", "--no-verify", "-m", "b");
  const changed = changedFiles(repoDir, "HEAD^1", "HEAD");
  assert.deepEqual([...changed].sort(), [...names].sort());
  assert.equal(selectEncoreTests(changed, repo).mode, "full");
});

test("verify narrows to turbo --affected only inside the workspace trees, never into main (H2)", () => {
  const scope = (paths, baseRef = "integrate/launch") => verifyScope(paths, { baseRef });
  for (const path of [
    "packages/academorix/cli/src/core/scripts/check/guard-queries.script.mjs",
    "packages/academorix/cli/src/core/scripts/event-catalogue/event-versions.script.mjs",
    ".github/actions/setup/action.yml",
    ".github/workflows/e2e.yml",
    "package.json",
    "pnpm-workspace.yaml",
    ".npmrc",
    "turbo.jsonc",
    "packages/academorix/cli/src/core/scripts/check/check-rtl.script.mjs",
    "apps/academorix/docs/src/internal/domain-connect/academorix.com.custom-domain.json",
  ])
    assert.equal(scope([path, "apps/academorix/landing/page.tsx"]).affected, false, path);
  assert.equal(
    scope(["apps/academorix/landing/page.tsx", "docs/x.md", "packages/a/src/x.ts"]).affected,
    true,
  );
  assert.equal(
    scope(["services/academy/people/src/modules/athletes/services/core.ts"]).affected,
    true,
  );
  assert.equal(scope(["apps/academorix/landing/page.tsx"], "main").affected, false);
  assert.equal(scope(["apps/academorix/landing/café.tsx"]).affected, false);
});

test("step outputs refuse control characters", () => {
  const file = join(dir, "out-ctl");
  writeFileSync(file, "");
  assert.throws(() => writeGithubOutputs({ reason: "a\nmode=none" }, file), /control character/);
  writeGithubOutputs({ reason: "ok = fine" }, file);
  assert.deepEqual(readOutputs(file), { reason: "ok = fine" });
});

// A second fixture: the first plus a test that reads the locales, one reaching people's database by
// name, and people's declared database.
const dir2 = (() => {
  const d = fixtureRepo();
  const extra = {
    "services/care/safety/src/__tests__/consent-text.test.ts":
      'import { readFileSync } from "node:fs";\nreadFileSync(join(__dirname, "../../../packages/figentra/i18n/assets/lang/en.json"));\n',
    "services/academy/people/src/infra/database.ts":
      'import { SQLDatabase } from "encore.dev/storage/sqldb";\nexport const db = new SQLDatabase("people", { migrations: "./migrations" });\n',
    "services/insights/feed/people-read.test.ts":
      'import { SQLDatabase } from "encore.dev/storage/sqldb";\nconst peopleDb = SQLDatabase.named("people");\n',
  };
  for (const [name, body] of Object.entries(extra)) {
    mkdirSync(dirname(join(d, name)), { recursive: true });
    writeFileSync(join(d, name), body);
  }
  return d;
})();
const repo2 = scanRepo(dir2);

test("tests that read the repository run on every backend change and on the data they read (M4)", () => {
  // Any backend change: the ALWAYS tests run with the rest.
  assert.ok(
    selectEncoreTests(["services/platform/quiet/api.ts"], repo2).files.includes(
      "care/safety/src/__tests__/consent-text.test.ts",
    ),
  );
  // A locale file is no backend package, but consent-text reads it.
  const s = selectEncoreTests(["packages/figentra/i18n/assets/lang/en.json"], repo2);
  assert.equal(s.mode, "affected");
  assert.deepEqual(s.files, ["care/safety/src/__tests__/consent-text.test.ts"]);
  assert.equal(selectEncoreTests(["apps/admin/x.css"], repo2).mode, "none");
});

test("a migration runs the files reaching its database by name from another service (M4)", () => {
  assert.deepEqual([...repo2.databasesIn.get("academy/people")], ["people"]);
  const s = selectEncoreTests(["services/academy/people/migrations/2_more.up.sql"], repo2);
  assert.ok(s.files.includes("insights/feed/people-read.test.ts"));
  assert.ok(
    !selectEncoreTests(
      ["services/academy/people/src/modules/athletes/services/core.ts"],
      repo2,
    ).files.includes("insights/feed/people-read.test.ts"),
  );
});

test("the auth handler is a foundation: a change to it runs the full suite (M2)", () => {
  assert.equal(AUTH_HANDLER, "services/id/identity/src/modules/identity/services/auth.service.ts");
  // The real file: a rename must move the constant with it.
  assert.ok(
    /\bnew\s+Gateway\s*\(/.test(readFileSync(join(here, "../../../../..", AUTH_HANDLER), "utf8")),
    "AUTH_HANDLER no longer declares the Gateway",
  );
  const s = selectEncoreTests([AUTH_HANDLER], repo2);
  assert.equal(s.mode, "full");
  assert.match(
    s.reason,
    /id\/identity\/src\/modules\/identity\/services\/auth\.service\.ts \(the auth handler/,
  );
  assert.deepEqual(shardPlan(s, {}), { shards: FULL_SHARDS, minutes: 0 });
  // Only that file: its test and its neighbours stay a normal selection.
  assert.equal(foundationReason("services/platform/identity/auth.test.ts", []), null);
  assert.equal(foundationReason("services/platform/identity/sessions.ts", []), null);
  assert.equal(foundationReason("services/platform/identity/auth.md", []), null);
});

test("a change under the marketing pages runs the public help corpus test", () => {
  const d = fixtureRepo();
  const t = "academorix/assistant/src/__tests__/public-help-corpus.test.ts";
  mkdirSync(join(d, "services/academorix/assistant/src/__tests__"), { recursive: true });
  writeFileSync(
    join(d, "services", t),
    'import { AI_PAGES } from "../../../../../apps/academorix/landing/src/constants/marketing/content/docs/ai";\n',
  );
  const r = scanRepo(d);
  // A file the test imports, and one only its imports reach (the scan stops at services/).
  for (const path of [
    "apps/academorix/landing/src/constants/marketing/content/docs/ai.constant.ts",
    "apps/academorix/landing/src/functions/marketing/facts.function.ts",
  ]) {
    const s = selectEncoreTests([path], r);
    assert.equal(s.mode, "affected", path);
    assert.deepEqual(s.files, [t], path);
  }
  assert.equal(selectEncoreTests(["apps/academorix/landing/lib/other.ts"], r).mode, "none");
});

test("the three repository readers of the launch branch are listed where their data is", () => {
  for (const t of [
    "care/safety/src/__tests__/video-consent-text.test.ts",
    "platform/service-kit/__tests__/env-config.test.ts",
    "platform/tenancy/src/modules/erasure/__tests__/erasure-services.test.ts",
  ])
    assert.ok(ALWAYS.includes(t), t);
  assert.deepEqual(READS["care/safety/src/__tests__/video-consent-text.test.ts"], [
    "packages/figentra/i18n/assets/lang/",
  ]);
});

test("the tool cap test reruns when the engine step call it reads changes (ACA-2131)", () => {
  assert.deepEqual(READS["academorix/assistant/src/modules/agent/__tests__/tool-cap.test.ts"], [
    "services/platform/ai/src/modules/ai/functions/step-call.function.ts",
  ]);
});

test("importing the selection needs no TypeScript loader (the pre-push hook on Node before 22.18)", () => {
  const source = readFileSync(
    join(here, "../../src/core/scripts/ci/encore-affected.script.mjs"),
    "utf8",
  );
  assert.doesNotMatch(source, /^\s*import\s[^;]*?from\s*["'][^"']+\.ts["']/ms);
  assert.match(
    source,
    /await import\("\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/services\/scripts\/test-shards\.ts"\)/,
  );
});

test("every test in this repository that reads the file system beyond its folder is listed", () => {
  const services = join(here, "../../../../../services");
  const real = scanRepo(join(here, "../../../../.."));
  const listed = new Set([...ALWAYS, ...Object.keys(READS), ...OWN_SERVICE_READERS, ...SEPARATE]);
  const unlisted = real.tests.filter(
    (t) => readsRepo(readFileSync(join(services, t), "utf8")) && !listed.has(t),
  );
  assert.deepEqual(unlisted, [], "add them to ALWAYS, READS or OWN_SERVICE_READERS");
  const missing = [...listed].filter((t) => !real.tests.includes(t));
  assert.deepEqual(missing, [], "a listed test no longer exists");
  assert.equal(readsRepo('import { x } from "../../lib/x";\nreadFileSync("./own.json");'), false);
  assert.equal(readsRepo('readdirSync(join(__dirname, "..", "..", "..", "..", ".."));'), true);
});
