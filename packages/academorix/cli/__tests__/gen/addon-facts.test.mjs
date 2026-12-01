// node --test packages/academorix/cli/__tests__/gen/addon-facts.test.mjs  (pnpm academorix test gen)
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  FACTS_PATH,
  MANIFESTS_PATH,
  blankComments,
  buildFacts,
  buildFromDisk,
  cacheKeyspacesIn,
  filePurposesIn,
  parseAddOnCatalogue,
  parseManifests,
  render,
  sourceFacts,
  tablesFromEntities,
  tablesFromMigrations,
} from "../../src/core/scripts/gen/addon-facts.script.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");

const MANIFESTS = `
export const ADD_ON_MANIFESTS = [
  defineAddOn({
    id: "payroll",
    kind: "add_on",
    entitlementKey: "payroll",
    minimumPlan: "starter",
    meters: [{ meter: "payroll.employees", reportedBy: "a pay run (with a } in it)" }],
    entryPoints: { console: ["/finance/payroll"], mobile: [] },
    services: [{ name: "finance", shared: true }],
  }),
  defineAddOn({
    id: "wearables",
    kind: "add_on",
    entitlementKey: "wearables",
    minimumPlan: "starter",
    meters: [],
    services: [{ name: "wearables", shared: false }, { name: "extra", shared: false }],
  }),
];
`;

test("parseManifests reads the plain literals, braces inside strings included", () => {
  const list = parseManifests(MANIFESTS);
  assert.equal(list.length, 2);
  assert.deepEqual(list[0], {
    id: "payroll",
    kind: "add_on",
    entitlementKey: "payroll",
    minimumPlan: "starter",
    meters: ["payroll.employees"],
    services: [{ name: "finance", shared: true }],
  });
  assert.deepEqual(
    list[1].services.map((s) => s.name),
    ["wearables", "extra"],
  );
});

test("parseAddOnCatalogue reads minimumPlan, null included", () => {
  const text = `
export const ADD_ONS = {
  e_signatures: addOn({
    id: "e_signatures",
    minimumPlan: null,
  }),
  payroll: addOn({
    id: "payroll",
    minimumPlan: "starter",
  }),
};`;
  assert.deepEqual(parseAddOnCatalogue(text), {
    e_signatures: { minimumPlan: null },
    payroll: { minimumPlan: "starter" },
  });
  assert.deepEqual(parseAddOnCatalogue("nothing here"), {});
});

test("tables come from CREATE minus DROP, with schema prefixes and comments handled", () => {
  const tables = tablesFromMigrations([
    "-- CREATE TABLE ghost (x int);\nCREATE TABLE IF NOT EXISTS pay_runs (id uuid);\nCREATE TABLE public.expenses (id uuid);",
    'CREATE TABLE "old_things" (id int);\nDROP TABLE IF EXISTS old_things;',
  ]);
  assert.deepEqual(tables.sort(), ["expenses", "pay_runs"]);
  assert.deepEqual(tablesFromEntities('// tableName: "no"\n  tableName: "posts",'), ["posts"]);
});

test("file purposes and cache keyspaces are read from code, never from comments", () => {
  const text = `
/* purpose: "in_block_comment" */
// purpose: "in_line_comment"
if (f.purpose !== "expense_receipt") throw new Error("x");
export const MEDIA_PURPOSE = "community_media";
await files.remove({ ownerId: id, purpose: "export" });
attachFiles({ purposes: ["a_one", "b_two"] });
const k = new StructKeyspace(cluster, { keyPattern: "finance/job-input/:tenant/:job" });
// keyPattern: "nope"
`;
  assert.deepEqual(filePurposesIn(text).sort(), [
    "a_one",
    "b_two",
    "community_media",
    "expense_receipt",
    "export",
  ]);
  assert.deepEqual(cacheKeyspacesIn(text), ["finance/job-input/:tenant/:job"]);
  assert.equal(blankComments("a /* x\ny */ b").split("\n").length, 2);
});

test("sourceFacts skips tests and sorts without duplicates", () => {
  const facts = sourceFacts([
    {
      path: "services/a/migrations/1.up.sql",
      text: "CREATE TABLE zed (a int);CREATE TABLE alpha (a int);",
    },
    { path: "services/a/entities.ts", text: 'tableName: "alpha",' },
    { path: "services/a/x.ts", text: 'if (f.purpose === "p_two") {}' },
    { path: "services/a/x.test.ts", text: 'if (f.purpose === "from_test") {}' },
  ]);
  assert.deepEqual(facts, {
    tables: ["alpha", "zed"],
    filePurposes: ["p_two"],
    cacheKeyspaces: [],
  });
});

const ACTIONS = {
  actions: [
    {
      service: "wearables",
      permission: ["wearables.view"],
      permissionChecks: ["settings.tenant.view"],
    },
    {
      service: "wearables",
      permission: ["wearables.connect", "wearables.view"],
      permissionChecks: [],
    },
    { service: "finance", permission: ["payroll.view"], permissionChecks: [] },
  ],
};
const EVENTS = {
  topics: [
    {
      topic: "wearable-connection-changed",
      service: "wearables",
      version: 1,
      subscriptions: [{ name: "finance-x", service: "finance", source: "s" }],
    },
    {
      topic: "enrollment-changed",
      service: "people",
      version: 1,
      subscriptions: [{ name: "wearables-placements", service: "wearables", source: "s" }],
    },
  ],
};

test("buildFacts joins actions, events and source per service, shared flag kept", () => {
  const doc = buildFacts({
    manifests: parseManifests(MANIFESTS),
    dirs: { finance: "services/academorix/money/finance", wearables: "services/academorix/coaching/wearables" },
    actions: ACTIONS,
    events: EVENTS,
    sourceOf: (dir) => [{ path: `${dir}/c.ts`, text: `keyPattern: "${dir}/k"` }],
  });
  assert.equal(doc.total, 2);
  const payroll = doc.addons.find((a) => a.id === "payroll");
  assert.equal(payroll.sharedService, true);
  assert.deepEqual(payroll.services[0].permissions, ["payroll.view"]);
  assert.deepEqual(payroll.services[0].topicsIn, [
    { topic: "wearable-connection-changed", subscription: "finance-x" },
  ]);
  const wear = doc.addons.find((a) => a.id === "wearables");
  assert.equal(wear.sharedService, false);
  const w = wear.services.find((s) => s.name === "wearables");
  assert.deepEqual(w.permissions, ["settings.tenant.view", "wearables.connect", "wearables.view"]);
  assert.deepEqual(w.topicsOut, [{ topic: "wearable-connection-changed", version: 1 }]);
  assert.deepEqual(w.topicsIn, [
    { topic: "enrollment-changed", subscription: "wearables-placements" },
  ]);
  assert.deepEqual(w.cacheKeyspaces, ["services/academorix/coaching/wearables/k"]);
  const missing = wear.services.find((s) => s.name === "extra");
  assert.equal(missing.dir, null);
  assert.deepEqual(missing.tables, []);
});

test("the output is deterministic and carries no date or absolute path", () => {
  const args = {
    manifests: parseManifests(MANIFESTS).reverse(),
    dirs: { finance: "services/academorix/money/finance" },
    actions: ACTIONS,
    events: EVENTS,
    sourceOf: () => [],
  };
  const a = render(buildFacts(args));
  const b = render(buildFacts({ ...args, manifests: [...args.manifests].reverse() }));
  assert.equal(a, b);
  assert.match(a, /^\{\n "note": "Generated by pnpm academorix gen addon-facts - do not edit/);
  assert.doesNotMatch(a, /\/Users\/|\d{4}-\d{2}-\d{2}/);
});

test(
  "the committed apps/academorix/help/src/internal/api/addons.json matches the code",
  { skip: !existsSync(join(root, MANIFESTS_PATH)) },
  () => {
    const doc = buildFromDisk(root);
    assert.equal(readFileSync(join(root, FACTS_PATH), "utf8"), render(doc));
    assert.deepEqual(
      doc.addons.map((a) => a.id),
      ["live_streaming", "payroll", "wearables"],
    );
    for (const a of doc.addons)
      for (const s of a.services) assert.ok(s.dir, `${a.id}: ${s.name} has a directory`);
    assert.equal(doc.addons.find((a) => a.id === "wearables").sharedService, false);
    assert.equal(doc.addons.find((a) => a.id === "payroll").sharedService, true);
  },
);
