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
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  backendPackageDirs,
  clientCalls,
  endpointsDeclared,
  FULL_SHARDS,
  MAX_CALL_HOPS,
  scanRepo,
  selectEncoreTests,
  shardPlan,
  SHARD_TARGET_MS,
  SMOKE_TEST,
  subscriptionTopics,
} from "./encore-affected.mjs";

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
  "packages/academorix/web-ui/package.json": json({ name: "@x/web-ui" }),
  "packages/academorix/web-ui/src/index.ts": "export const ui = 1;\n",
  "apps/web/package.json": json({ name: "@x/web", dependencies: { "@x/web-ui": "workspace:^" } }),

  "services/lib/errors.ts": "export class AppError extends Error {}\n",
  "services/lib/errors.test.ts": 'import { AppError } from "./errors";\n',

  "services/academy/people/encore.service.ts": service("people"),
  "services/academy/people/core.ts": "export const normalise = (s: string) => s.trim();\n",
  "services/academy/people/athletes.ts":
    'import { api } from "encore.dev/api";\nimport { normalise } from "./core";\nimport { AppError } from "../../lib/errors";\n' +
    "export const getAthlete = api({}, async () => ({ name: normalise(' a ') }));\n" +
    "export const listAthletes = api<{}, {}>({}, async () => ({}));\n",
  "services/academy/people/events.ts":
    'import { Topic } from "encore.dev/pubsub";\nexport const athleteChanged = new Topic("athlete-changed", {});\n',
  "services/academy/people/migrations/1_init.up.sql": "CREATE TABLE athletes (id text);\n",
  "services/academy/people/athletes.test.ts":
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
    'import { Subscription } from "encore.dev/pubsub";\nimport { athleteChanged as changed } from "../../academy/people/events";\n' +
    'export const _ = new Subscription(changed, "safety-athlete", { handler: async () => {} });\n',
  "services/care/safety/login.test.ts": "export {};\n",

  "services/insights/feed/encore.service.ts": service("feed"),
  "services/insights/feed/flow.test.ts":
    'import { athleteChanged } from "../../academy/people/events";\n',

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
  assert.deepEqual(repo.endpoints.get("academy/people/athletes.ts"), [
    "getAthlete",
    "listAthletes",
  ]);
  assert.deepEqual([...repo.callers.get("people.getAthlete")].sort(), [
    "academy/people/athletes.test.ts",
    "money/commerce/cart.ts",
  ]);
  assert.deepEqual(
    [...repo.subscribers.get("care/safety/subscriptions.ts")],
    ["academy/people/events"],
  );
});

test("a changed shared lib file runs the full suite", () => {
  const s = select(["services/lib/errors.ts"]);
  assert.equal(s.mode, "full");
  assert.match(s.reason, /services\/lib\/errors\.ts \(shared backend code\)/);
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
    "ci/scripts/encore-affected.mjs",
    "packages/figentra/kit/src/index.ts",
    // reached only through @x/kit's own dependencies
    "packages/figentra/core/src/index.ts",
  ])
    assert.equal(select([path]).mode, "full", path);
});

test("a package the backend doesn't import, docs and notes run nothing", () => {
  for (const changed of [
    ["packages/academorix/web-ui/src/index.ts", "apps/web/page.tsx"],
    ["docs/adr/0001.md", ".github/workflows/ci.yml"],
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
  const s = select(["services/academy/people/core.ts"]);
  assert.equal(s.mode, "affected");
  assert.deepEqual(s.services, ["academy/people"]);
  assert.deepEqual(s.files, [
    // the changed service's own tests
    "academy/people/athletes.test.ts",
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
  const s = select(["services/academy/people/core.ts"], { maxHops: Infinity });
  assert.ok(s.files.includes("insights/reports/summary.test.ts"));
  assert.ok(s.files.includes("platform/audit/trail.test.ts"));
  assert.ok(!s.files.includes("money/commerce/other.test.ts"));
});

test("a changed migration affects every endpoint of its service", () => {
  const s = select(["services/academy/people/migrations/1_init.up.sql"]);
  // listAthletes isn't called by anyone and getAthlete is: the callers of either run.
  assert.ok(s.files.includes("money/commerce/cart-unit.test.ts"));
  assert.ok(s.files.includes("academy/people/athletes.test.ts"));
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

test("shards: one per SHARD_TARGET_MS of measured time, at least one, at most the file count and 24", () => {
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
        'import * as ev from "../../academy/people/events";\nimport { local } from "./local";\nnew Subscription(ev.x, "a", {});\nnew Subscription<T>(local, "b", {});\nnew Subscription(inFile, "c", {});',
      ),
    ].sort(),
    ["academy/people/events", "care/safety/local", "care/safety/subs"],
  );
});

test("the CLI writes the step outputs backend.yml reads", () => {
  const out = join(dir, "github-output");
  const summary = join(dir, "step-summary");
  writeFileSync(out, "");
  const changed = join(dir, "changed.txt");
  writeFileSync(changed, "services/academy/people/core.ts\n");
  execFileSync(
    process.execPath,
    [
      join(here, "encore-affected.mjs"),
      "--repo",
      dir,
      "--changed-from",
      changed,
      "--github-output",
    ],
    { env: { ...process.env, GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: summary }, encoding: "utf8" },
  );
  const outputs = Object.fromEntries(
    readFileSync(out, "utf8")
      .trim()
      .split("\n")
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
  );
  assert.equal(outputs.mode, "affected");
  assert.equal(
    outputs.files,
    "academy/people/athletes.test.ts money/commerce/cart-unit.test.ts money/commerce/cart.test.ts",
  );
  assert.equal(outputs.shards, "1");
  assert.deepEqual(JSON.parse(outputs.matrix), [1]);
  assert.match(readFileSync(summary, "utf8"), /3 affected files/);

  writeFileSync(out, "");
  execFileSync(
    process.execPath,
    [
      join(here, "encore-affected.mjs"),
      "--repo",
      dir,
      "--full",
      "pull request into main",
      "--github-output",
    ],
    { env: { ...process.env, GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: summary }, encoding: "utf8" },
  );
  const full = readFileSync(out, "utf8");
  // A gate escalates any reach to the full suite, and stays empty when nothing is reached.
  const gate = (path) => {
    writeFileSync(changed, `${path}\n`);
    return JSON.parse(
      execFileSync(
        process.execPath,
        [
          join(here, "encore-affected.mjs"),
          "--repo",
          dir,
          "--changed-from",
          changed,
          "--full-if-backend",
          "into main",
        ],
        { encoding: "utf8" },
      ),
    );
  };
  assert.equal(gate("services/academy/people/core.ts").mode, "full");
  assert.equal(gate("services/academy/people/core.ts").shards, FULL_SHARDS);
  assert.equal(gate("docs/x.md").mode, "none");
  assert.match(full, /^mode=full$/m);
  assert.match(full, /^files=$/m);
  assert.deepEqual(
    JSON.parse(/^matrix=(.*)$/m.exec(full)[1]),
    Array.from({ length: FULL_SHARDS }, (_, i) => i + 1),
  );
});
