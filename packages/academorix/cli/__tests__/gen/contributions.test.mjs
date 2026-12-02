// node --test packages/academorix/cli/__tests__/gen/contributions.test.mjs  (pnpm academorix test gen)
// ADR 0084 wave 0 (ACA-2961): the literal reader, the `ai` block refusals, the kinds list, the
// parity diff and the contribution-boundaries baseline.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadTypeScript } from "../../src/core/api/functions/handler-facts.function.mjs";
import {
  compareBaseline,
  renderBaseline,
} from "../../src/core/check/functions/contribution-boundaries.function.mjs";
import {
  aiBlocksIn,
  aiRefusals,
  declarationsIn,
  icuArgs,
  moduleOf,
  parityDiff,
  REGISTRY_KINDS,
  renderServerRegistry,
  snake,
  VISIBLE_KINDS,
} from "../../src/core/gen/functions/contributions.function.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const ts = loadTypeScript(root);

test("the kinds match CONTRIBUTION_KINDS and VISIBLE_CONTRIBUTION_KINDS of the api package", () => {
  const text = readFileSync(
    join(root, "packages/academorix/api/src/core/contributions.ts"),
    "utf8",
  );
  const list = (name) =>
    [
      ...new RegExp(`export const ${name} = \\[([\\s\\S]*?)\\]`)
        .exec(text)[1]
        .matchAll(/"([a-z_]+)"/g),
    ].map((m) => m[1]);
  assert.deepEqual(REGISTRY_KINDS, list("CONTRIBUTION_KINDS"));
  assert.deepEqual(VISIBLE_KINDS, list("VISIBLE_CONTRIBUTION_KINDS"));
});

test("a declaration is read as a literal; a variable or a call is refused", () => {
  const ok = declarationsIn(
    ts,
    "x.widget.ts",
    'export default defineWidget({ key: "academorix.people.roster", sizes: ["s", "m"], order: -1, flag: null } as const);',
    "defineWidget",
  );
  assert.deepEqual(ok[0].value, {
    key: "academorix.people.roster",
    sizes: ["s", "m"],
    order: -1,
    flag: null,
  });
  const bad = declarationsIn(
    ts,
    "x.widget.ts",
    "const k = 'a'; defineWidget({ key: k });",
    "defineWidget",
  );
  assert.ok(bad[0].error);
  const call = declarationsIn(ts, "x.widget.ts", "defineWidget({ key: make() });", "defineWidget");
  assert.ok(call[0].error);
});

test("an ai block is found on a service declaration entry with its action, permission and handler", () => {
  const text = `export default { endpoints: [{ kind: "query", name: "myTeams", permission: "teams.view",
    handler: { file: "./modules/teams/actions/api.action", export: "x" },
    meta: { risk: "L0", ai: { name: "my_teams", default: false } } }] };`;
  const [b] = aiBlocksIn(ts, "services/academorix/scheduling/src/service.declaration.ts", text);
  assert.equal(b.action, "myTeams");
  assert.equal(b.permission, "teams.view");
  assert.equal(b.handlerFile, "./modules/teams/actions/api.action");
  assert.deepEqual(b.value, { name: "my_teams", default: false });
});

const tool = (over = {}) => ({
  unit: "services/academorix/scheduling",
  product: "academorix",
  module: "teams",
  action: "myTeams",
  service: "scheduling",
  key: "academorix.teams.my_teams",
  source: "services/academorix/scheduling/src/service.declaration.ts",
  line: 1,
  meta: {},
  declaration: {
    name: "my_teams",
    description: "The caller's teams.",
    kind: "read",
    output: { allow: ["id"], view: null },
    risk: "L0",
    approval: "none",
    dataClasses: [],
    personal: "none",
    minors: false,
    dpia: null,
    consent: null,
    channels: ["in_app"],
    audience: ["coach"],
    flag: null,
    origin: "hand",
    eval: "teams.my_teams",
    default: false,
    ...over,
  },
});
const ctx = {
  dataClasses: { entries: {} },
  neverLines: { services: ["medical"], patterns: [{ refusal: "payroll_or_bank", re: /payroll/i }] },
};

test("a clean ai block has no refusal", () => {
  assert.deepEqual(aiRefusals(tool(), ctx), []);
});

test("gen refuses default true, L3, special, a missing DPIA and a minors block on a guarded channel", () => {
  const rules = (over, extra = {}) =>
    aiRefusals({ ...tool(over), ...extra }, ctx).map((r) => r.rule);
  assert.ok(rules({ default: true }).includes("default"));
  assert.ok(rules({ risk: "L3" }).includes("ai-never-line"));
  assert.ok(rules({ personal: "special" }).includes("ai-never-line"));
  assert.ok(rules({ personal: "pii" }).includes("ai-dpia"));
  assert.ok(
    rules({
      minors: true,
      channels: ["mcp"],
      dpia: { piiRow: "x", note: "policies/x.md#in_app" },
    }).includes("ai-dpia"),
  );
  assert.ok(
    !rules({
      minors: true,
      channels: ["mcp"],
      dpia: { piiRow: "x", note: "policies/x.md#mcp" },
    }).includes("ai-dpia"),
  );
  assert.ok(rules({}, { service: "medical" }).includes("ai-never-line"));
  assert.ok(rules({ name: "payroll_run" }).includes("ai-never-line"));
  assert.ok(rules({ origin: "declared" }).includes("value"));
});

test("owners, keys and messages", () => {
  assert.equal(moduleOf("services/a/b/src/modules/teams/x.widget.ts"), "teams");
  assert.equal(moduleOf("apps/academorix/console/src/x.ts"), null);
  assert.equal(snake("myTeams"), "my_teams");
  assert.deepEqual(icuArgs("{name} has {count, plural, one {# item} other {# items}}"), [
    "count",
    "name",
  ]);
});

test("the server registry is typed and hashed, and empty in wave 0", () => {
  const text = renderServerRegistry([]);
  assert.match(text, /CONTRIBUTION_REGISTRY: readonly ContributionRegistryEntry\[\] = \[\];/);
  assert.match(text, /CONTRIBUTION_REGISTRY_HASH = "sha256:[0-9a-f]{64}"/);
});

test("parity: a renamed id is the same item; an unexplained loss fails", () => {
  const snapshot = {
    rows: [{ row: 3, kind: "menu", ids: ["athletes", "teams"] }],
    generated: { menu: [] },
  };
  const current = {
    rows: [{ row: 3, ids: ["teams"] }],
    generated: { menu: ["academorix.people.athletes"] },
  };
  const map = { entries: [{ row: 3, from: "athletes", to: "academorix.people.athletes" }] };
  assert.deepEqual(parityDiff(snapshot, current, map), []);
  assert.deepEqual(parityDiff(snapshot, current, { entries: [] }), [
    { row: 3, kind: "menu", id: "athletes" },
  ]);
});

test("the baseline only shrinks: a new or grown finding is reported, a smaller one asks for an update", () => {
  const rows = [
    { rule: "central-list", path: "a.ts", detail: "row 3", count: 5 },
    { rule: "central-list", path: "b.ts", detail: "row 4", count: 2 },
  ];
  const baseline = JSON.parse(renderBaseline(rows));
  assert.deepEqual(compareBaseline(rows, baseline), { added: [], grown: [], shrunk: [] });
  const next = [
    { rule: "central-list", path: "a.ts", detail: "row 3", count: 6 },
    { rule: "central-list", path: "c.ts", detail: "row 9", count: 1 },
  ];
  const { added, grown, shrunk } = compareBaseline(next, baseline);
  assert.equal(added.length, 1);
  assert.equal(grown[0].was, 5);
  assert.equal(shrunk[0].path, "b.ts");
});
