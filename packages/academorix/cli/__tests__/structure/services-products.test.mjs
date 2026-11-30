// node --test packages/academorix/cli/__tests__/structure/services-products.test.mjs  (pnpm academorix test structure)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { stalePathFindings } from "../../src/core/structure/stale-paths.function.mjs";
import {
  applyProductsPlan,
  buildProductsPlan,
  leftovers,
  mergeProductsPlan,
  pendingCount,
  planUnitRenames,
  placementOf,
  rewriteServicePaths,
  rowsOf,
} from "../../src/core/structure/services-products.function.mjs";
import { resourceInventory } from "../../src/core/structure/services-resources.function.mjs";

const put = (root, rel, text) => {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
};
const text = (root, rel) => readFileSync(join(root, rel), "utf8");

const service = (name) =>
  `import { Service } from "encore.dev/service";\nexport default new Service("${name}");\n`;

/** Two services in domain folders, the shared lib, a workflow that names them, docs, and a product map that places them. */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "services-products-"));
  const people = "services/academy/people";
  put(root, `${people}/encore.service.ts`, service("people"));
  put(
    root,
    `${people}/src/modules/people/actions/api.ts`,
    'import { gate } from "../../../../../../platform/identity/src/modules/identity/functions/gate";\nimport { rule } from "../functions/rules";\nimport { guard } from "#lib/errors";\nvoid gate; void rule; void guard;\n',
  );
  put(root, `${people}/src/modules/people/functions/rules.ts`, "export const rule = 1;\n");
  put(
    root,
    `${people}/src/modules/people/listeners/settings.ts`,
    'import { rule } from "../functions/rules";\nexport const read = rule;\n',
  );
  put(root, `${people}/src/database/seeders/demo-data.ts`, "export const seed = 1;\n");
  put(
    root,
    `${people}/src/modules/people/__tests__/api.test.ts`,
    'import "../actions/api";\nimport "../listeners/settings";\n',
  );
  put(
    root,
    `${people}/src/modules/people/functions/rules.test.ts`,
    'import { rule } from "./rules";\nvoid rule;\n',
  );
  put(
    root,
    `${people}/README.md`,
    "# people\nSee services/lib/errors.ts and services/academy/people/src/modules/people/actions/api.ts.\n",
  );
  const identity = "services/platform/identity";
  put(root, `${identity}/encore.service.ts`, service("identity"));
  put(root, `${identity}/src/modules/identity/functions/gate.ts`, "export const gate = 1;\n");
  put(root, "services/lib/errors.ts", "export const guard = () => {};\n");
  put(root, "services/lib/errors.test.ts", 'import { guard } from "./errors";\nvoid guard;\n');
  put(
    root,
    ".github/workflows/backend.yml",
    "paths:\n  - services/academy/people/**\n  - services/platform/identity/src/modules/identity/functions/gate.ts\n  - services/lib/errors.ts\n  - services/care/other/x.ts\n",
  );
  put(root, "docs/standards/x.md", "The rules are in services/academy/people/README.md.\n");
  put(root, "docs/adr/0001-frozen.md", "Frozen: services/academy/people/README.md.\n");
  put(
    root,
    ".generated/product-map.json",
    JSON.stringify({
      products: ["academorix", "platform", "id"],
      units: [
        { id: "services/academy/people", product: "academorix" },
        { id: "services/platform/identity", product: "platform" },
      ],
    }),
  );
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["add", "-A"], { cwd: root });
  return root;
}

test("placement: the owner placement beats the product map, the map beats the folder, and a service with no product is reported", () => {
  const root = fixture();
  put(root, "services/platform/lost/encore.service.ts", service("lost"));
  put(root, "services/odd/thing/encore.service.ts", service("thing"));
  const { placed, unplaced } = placementOf(root);
  assert.equal(placed.get("services/academy/people"), "academorix");
  assert.equal(placed.get("services/platform/identity"), "id"); // owner placement (platform in the map)
  assert.equal(placed.get("services/platform/lost"), "platform"); // already in a product folder
  assert.deepEqual(unplaced, ["services/odd/thing"]);
});

test("renames: a file in a kind folder takes the kind, a test goes into __tests__, another kind moves the file", () => {
  const root = fixture();
  put(root, "svc/src/modules/m/services/notice.function.ts", "export const n = 1;\n");
  put(root, "svc/src/modules/m/functions/notice-copy.fixtures.ts", "export const c = 1;\n");
  put(root, "svc/src/modules/m/actions/index.ts", "export {};\n");
  put(root, "svc/src/modules/m/actions/already.action.ts", "export const a = 1;\n");
  put(root, "svc/src/modules/m/models/thing.ts", "export const t = 1;\n");
  put(root, "svc/src/modules/m/actions/api.d.ts", "export {};\n");
  put(root, "svc/src/modules/m/types.ts", "export {};\n");
  const { moves, conflicts } = planUnitRenames(join(root, "svc"));
  assert.deepEqual(conflicts, []);
  assert.deepEqual(Object.fromEntries(moves), {
    "src/modules/m/functions/notice-copy.fixtures.ts":
      "src/modules/m/functions/notice-copy-fixtures.function.ts",
    "src/modules/m/models/thing.ts": "src/modules/m/models/thing.model.ts",
    "src/modules/m/services/notice.function.ts": "src/modules/m/functions/notice.function.ts",
  });
  const tests = planUnitRenames(join(root, "services/academy/people"));
  assert.deepEqual(
    Object.fromEntries(tests.moves)["src/modules/people/functions/rules.test.ts"],
    "src/modules/people/functions/__tests__/rules.test.ts",
  );
});

test("renames: two files that would meet, or a target that exists, are conflicts", () => {
  const root = fixture();
  put(root, "svc/src/modules/m/functions/a.b.ts", "export {};\n");
  put(root, "svc/src/modules/m/functions/a-b.ts", "export {};\n");
  put(root, "svc/src/modules/m/actions/x.ts", "export {};\n");
  put(root, "svc/src/modules/m/actions/x.action.ts", "export {};\n");
  const { conflicts } = planUnitRenames(join(root, "svc"));
  assert.equal(conflicts.length, 2);
  assert.match(conflicts.join("\n"), /both become/);
});

test("plan: units move to their product folder and the shared lib to service-kit, and nothing is moved by planning", () => {
  const root = fixture();
  const plan = buildProductsPlan(root);
  assert.deepEqual(
    plan.units.map((u) => [u.from, u.to]),
    [
      ["services/academy/people", "services/academorix/people"],
      ["services/lib", "services/platform/service-kit"],
      ["services/platform/identity", "services/id/identity"],
    ],
  );
  const people = plan.renames.find((r) => r.unit === "services/academorix/people");
  assert.ok(
    people.moves.some(
      ([from, to]) => from.endsWith("actions/api.ts") && to.endsWith("actions/api.action.ts"),
    ),
  );
  const kit = plan.renames.find((r) => r.unit === "services/platform/service-kit");
  assert.deepEqual(kit.moves, [["errors.test.ts", "__tests__/errors.test.ts"]]);
  assert.ok(existsSync(join(root, "services/academy/people/encore.service.ts")));
  assert.equal(plan.unplaced.length, 0);
  assert.equal(plan.conflicts.length, 0);
});

test("apply: units move, imports and path strings follow, docs stay unless asked, a frozen record never changes, and a second run does nothing", () => {
  const root = fixture();
  const plan = buildProductsPlan(root);
  assert.ok(pendingCount(root, plan) > 0);
  const r = applyProductsPlan(root, plan, { phase: "units" });
  assert.deepEqual(r.units.broken, []);
  assert.ok(existsSync(join(root, "services/academorix/people/encore.service.ts")));
  assert.ok(existsSync(join(root, "services/id/identity/src/modules/identity/functions/gate.ts")));
  assert.ok(existsSync(join(root, "services/platform/service-kit/errors.ts")));
  assert.ok(!existsSync(join(root, "services/academy")), "an emptied folder is pruned");
  // a relative import into a moved service
  assert.match(
    text(root, "services/academorix/people/src/modules/people/actions/api.ts"),
    /"\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/id\/identity\/src\/modules\/identity\/functions\/gate"/,
  );
  // the workflow and the README follow the folders
  const flow = text(root, ".github/workflows/backend.yml");
  assert.match(flow, /services\/academorix\/people\/\*\*/);
  assert.match(flow, /services\/id\/identity\/src\/modules\/identity\/functions\/gate\.ts/);
  assert.match(flow, /services\/platform\/service-kit\/errors\.ts/);
  assert.match(flow, /services\/care\/other\/x\.ts/, "a path that did not move is left alone");
  assert.match(
    text(root, "services/academorix/people/README.md"),
    /services\/platform\/service-kit\/errors\.ts/,
  );
  // docs are not rewritten by default; a frozen record never is
  assert.match(text(root, "docs/standards/x.md"), /services\/academy\/people\/README\.md/);
  assert.match(text(root, "docs/adr/0001-frozen.md"), /services\/academy\/people\/README\.md/);
  assert.equal(applyProductsPlan(root, plan, { phase: "units" }).units, null);
  assert.equal(leftovers(root).length, 0);
  // the renames, on the moved tree
  const renamed = applyProductsPlan(root, plan, { phase: "renames" });
  assert.deepEqual(renamed.renames.broken, []);
  const api = "services/academorix/people/src/modules/people/actions/api.action.ts";
  assert.ok(existsSync(join(root, api)));
  assert.match(text(root, api), /"\.\.\/functions\/rules\.function"/);
  assert.match(
    text(root, "services/academorix/people/src/modules/people/__tests__/api.test.ts"),
    /"\.\.\/actions\/api\.action"/,
  );
  assert.match(
    text(root, "services/academorix/people/src/modules/people/functions/__tests__/rules.test.ts"),
    /"\.\.\/rules\.function"/,
  );
  assert.ok(existsSync(join(root, "services/platform/service-kit/__tests__/errors.test.ts")));
  assert.match(
    text(root, "services/platform/service-kit/__tests__/errors.test.ts"),
    /"\.\.\/errors"/,
  );
  assert.match(
    text(root, "services/academorix/people/README.md"),
    /services\/academorix\/people\/src\/modules\/people\/actions\/api\.action\.ts/,
  );
  assert.equal(pendingCount(root, plan), 0);
  assert.equal(applyProductsPlan(root, plan).renames, null);
  // the merged plan keeps the applied moves, so --plan after --apply does not lose them
  const again = mergeProductsPlan(root, buildProductsPlan(root), plan);
  assert.equal(JSON.stringify(again), JSON.stringify(plan));
});

test("docs: --docs rewrites the internal docs and still leaves a frozen record alone", () => {
  const root = fixture();
  const plan = buildProductsPlan(root);
  applyProductsPlan(root, plan, { phase: "units", docs: true });
  assert.match(text(root, "docs/standards/x.md"), /services\/academorix\/people\/README\.md/);
  assert.match(text(root, "docs/adr/0001-frozen.md"), /services\/academy\/people\/README\.md/);
});

test("path strings: an exact file follows its rename (also without the extension), and a relative prefix is kept", () => {
  const root = fixture();
  put(root, "tool/a.md", "See ../../services/a/x.ts, services/a/x and services/a/x.ts.\n");
  execFileSync("git", ["add", "-A"], { cwd: root });
  const rows = rowsOf([{ from: "services/a/x.ts", to: "services/a/x.function.ts" }]);
  assert.deepEqual(rewriteServicePaths(root, rows), ["tool/a.md"]);
  assert.equal(
    text(root, "tool/a.md"),
    "See ../../services/a/x.function.ts, services/a/x.function and services/a/x.function.ts.\n",
  );
});

test("stale paths: the products plan is read, so a reference to an old service path is reported", () => {
  const root = fixture();
  const plan = buildProductsPlan(root);
  applyProductsPlan(root, plan);
  mkdirSync(join(root, ".generated/structure"), { recursive: true });
  writeFileSync(join(root, ".generated/structure/services-products.json"), JSON.stringify(plan));
  put(root, "tools/note.md", "Old: services/academy/people/README.md\n");
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
    .split("\0")
    .filter(Boolean);
  files.push("tools/note.md", ".generated/structure/services-products.json");
  const found = stalePathFindings({
    files,
    read: (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : undefined),
  });
  const note = found.find((f) => f.path === "tools/note.md");
  assert.ok(note);
  assert.match(note.message, /services\/academy\/people.*services\/academorix\/people/);
});

test("resources: keyed by name, the inventory is the same before and after the products pass", () => {
  const root = fixture();
  put(
    root,
    "services/academy/people/src/infra/topics.ts",
    'import { Topic } from "encore.dev/pubsub";\nexport const t = new Topic<{ v: 1 }>("people-changed", { deliveryGuarantee: "at-least-once" });\n',
  );
  put(
    root,
    "services/lib/cache-cluster.ts",
    'import { CacheCluster } from "encore.dev/storage/cache";\nexport const cluster = new CacheCluster("shared", { evictionPolicy: "allkeys-lru" });\n',
  );
  const plain = resourceInventory(root);
  assert.ok(plain["academy/people"], "keyed by folder without byName");
  const before = resourceInventory(root, { byName: true });
  assert.deepEqual(Object.keys(before).sort(), ["people"]);
  execFileSync("git", ["add", "-A"], { cwd: root });
  applyProductsPlan(root, buildProductsPlan(root));
  assert.deepEqual(resourceInventory(root, { byName: true }), before);
});
