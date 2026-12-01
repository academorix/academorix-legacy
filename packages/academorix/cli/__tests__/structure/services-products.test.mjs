// node --test packages/academorix/cli/__tests__/structure/services-products.test.mjs  (pnpm academorix test structure)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { stalePathFindings } from "../../src/core/structure/functions/stale-paths.function.mjs";
import {
  UNIT_FILE_MOVES,
  UNIT_FIXUPS,
  applyFixups,
  applyProductsPlan,
  buildProductsPlan,
  leftovers,
  mergeProductsPlan,
  moveUnitFiles,
  pendingCount,
  pendingFiles,
  planUnitRenames,
  placementOf,
  rewritePlacement,
  rewriteServicePaths,
  rowsOf,
  sortTestWeights,
} from "../../src/core/structure/functions/services-products.function.mjs";
import { resourceInventory } from "../../src/core/structure/functions/services-resources.function.mjs";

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
  put(
    root,
    "apps/academorix/docs/src/internal/standards/x.md",
    "The rules are in services/academy/people/README.md.\n",
  );
  put(
    root,
    "apps/academorix/docs/src/internal/adr/0001-frozen.md",
    "Frozen: services/academy/people/README.md.\n",
  );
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
  put(root, "services/tsconfig.json", '{ "paths": { "#lib/*": ["./lib/*"] } }\n');
  put(
    root,
    "services/vite.config.ts",
    'export default { alias: { "#lib": path.resolve(import.meta.dirname, "./lib") } };\n',
  );
  put(
    root,
    "packages/academorix/cli/src/config/structure/product-units.json",
    JSON.stringify({ version: 1, status: "proposed", units: {} }),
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
  assert.ok(
    existsSync(join(root, "services/vitest.config.ts")),
    "the Vitest config takes its standard name",
  );
  assert.ok(!existsSync(join(root, "services/vite.config.ts")));
  assert.match(text(root, "services/vitest.config.ts"), /\.\/platform\/service-kit/);
  assert.equal(pendingFiles(root, plan).length, 0);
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
  assert.match(
    text(root, "apps/academorix/docs/src/internal/standards/x.md"),
    /services\/academy\/people\/README\.md/,
  );
  assert.match(
    text(root, "apps/academorix/docs/src/internal/adr/0001-frozen.md"),
    /services\/academy\/people\/README\.md/,
  );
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
  assert.match(
    text(root, "apps/academorix/docs/src/internal/standards/x.md"),
    /services\/academorix\/people\/README\.md/,
  );
  assert.match(
    text(root, "apps/academorix/docs/src/internal/adr/0001-frozen.md"),
    /services\/academy\/people\/README\.md/,
  );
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

test("bare paths: a key, a relative string and the weights follow the units; a relative lib import of the CLI does not", () => {
  const root = fixture();
  put(
    root,
    "services/scripts/help.ts",
    'const t = resolve(here, "../academy/people/generated/x.ts");\nconst k = "academy/people";\n',
  );
  put(
    root,
    "services/scripts/test-weights.json",
    JSON.stringify({
      unit: "ms",
      files: {
        "lib/errors.test.ts": 100,
        "academy/people/src/modules/people/functions/rules.test.ts": 200,
      },
    }),
  );
  put(
    root,
    "services/platform/identity/README.md",
    "Reads `../../lib/errors.ts` and `../lib/errors.ts`.\n",
  );
  put(
    root,
    "packages/academorix/cli/src/scripts/check/x.script.mjs",
    'import { f } from "../lib/findings.mjs";\nconst s = "platform/identity";\n',
  );
  put(root, "apps/web/note.ts", 'const a = "platform/identity";\n');
  execFileSync("git", ["add", "-A"], { cwd: root });
  const plan = buildProductsPlan(root);
  applyProductsPlan(root, plan, { phase: "units" });
  assert.equal(
    text(root, "services/scripts/help.ts"),
    'const t = resolve(here, "../academorix/people/generated/x.ts");\nconst k = "academorix/people";\n',
  );
  assert.equal(
    text(root, "services/id/identity/README.md"),
    "Reads `../../platform/service-kit/errors.ts` and `../lib/errors.ts`.\n",
  );
  assert.match(
    text(root, "packages/academorix/cli/src/scripts/check/x.script.mjs"),
    /"\.\.\/lib\/findings\.mjs"/,
  );
  assert.match(
    text(root, "packages/academorix/cli/src/scripts/check/x.script.mjs"),
    /"id\/identity"/,
  );
  assert.match(
    text(root, "apps/web/note.ts"),
    /"platform\/identity"/,
    "outside the scope a bare word is left alone",
  );
  const weights = JSON.parse(text(root, "services/scripts/test-weights.json"));
  assert.deepEqual(Object.keys(weights.files), [
    "academorix/people/src/modules/people/functions/rules.test.ts",
    "platform/service-kit/errors.test.ts",
  ]);
});

test("fixups: the compiler and test runner aliases follow the lib, once; a fixup that no longer fits is an error", () => {
  const root = fixture();
  moveUnitFiles(root, UNIT_FILE_MOVES);
  assert.deepEqual(applyFixups(root), ["services/tsconfig.json", "services/vitest.config.ts"]);
  assert.match(text(root, "services/tsconfig.json"), /\.\/platform\/service-kit\/\*/);
  assert.deepEqual(applyFixups(root), []);
  put(root, "services/tsconfig.json", "{}\n");
  assert.throws(() => applyFixups(root, UNIT_FIXUPS), /no longer fits/);
});

test("placement: keys and values follow the moves, a moved unit holds its product, the status and the folders are written, and a second run changes nothing", () => {
  const root = fixture();
  const file = "packages/academorix/cli/src/config/structure/product-units.json";
  put(
    root,
    file,
    JSON.stringify({
      version: 1,
      status: "proposed",
      units: {
        "services/academy/people": {
          product: "academorix",
          note: "next to services/platform/identity",
        },
        "services/platform/identity": { product: "platform" },
        "services/lib": { product: "shared" },
      },
      fileRules: [{ unit: "services/lib", match: "^errors$", product: "platform" }],
    }),
  );
  const plan = buildProductsPlan(root);
  assert.equal(rewritePlacement(root, plan.units), true);
  const doc = JSON.parse(text(root, file));
  assert.equal(doc.status, "owner accepted 29 Nov");
  assert.deepEqual(Object.keys(doc.units), [
    "services/academorix/people",
    "services/id/identity",
    "services/platform/service-kit",
  ]);
  assert.equal(doc.units["services/id/identity"].product, "id");
  assert.equal(
    doc.units["services/platform/service-kit"].product,
    "shared",
    "the shared code keeps its own product",
  );
  assert.match(doc.units["services/academorix/people"].note, /services\/id\/identity/);
  assert.equal(doc.fileRules[0].unit, "services/platform/service-kit");
  assert.equal(doc.folders["services/academy/people"], "services/academorix/people");
  assert.equal(rewritePlacement(root, plan.units), false);
});

test("weights: a moved key keeps the sorted order the writer uses", () => {
  const root = fixture();
  put(root, "services/scripts/test-weights.json", JSON.stringify({ files: { b: 1, a: 2 } }));
  assert.equal(sortTestWeights(root), true);
  assert.deepEqual(
    Object.keys(JSON.parse(text(root, "services/scripts/test-weights.json")).files),
    ["a", "b"],
  );
  assert.equal(sortTestWeights(root), false);
});

test("files: the Vitest config takes the name the standard gives it, every path string follows, and the plan records it", () => {
  const root = fixture();
  put(
    root,
    "services/README.md",
    "The runner reads `services/vite.config.ts` and `services/vite.config.ts:3`.\n",
  );
  execFileSync("git", ["add", "-A"], { cwd: root });
  const plan = buildProductsPlan(root);
  assert.deepEqual(plan.files, UNIT_FILE_MOVES);
  assert.equal(plan.summary.files, 1);
  assert.equal(pendingFiles(root, plan).length, 1);
  const changed = moveUnitFiles(root, pendingFiles(root, plan));
  assert.deepEqual(changed, ["services/README.md"]);
  assert.match(
    text(root, "services/README.md"),
    /services\/vitest\.config\.ts` and `services\/vitest\.config\.ts:3`/,
  );
  assert.equal(pendingFiles(root, plan).length, 0);
  assert.deepEqual(moveUnitFiles(root, pendingFiles(root, plan)), []);
  // a tree that was moved already keeps the record, and the stale-path rule reads it
  const again = buildProductsPlan(root);
  assert.deepEqual(again.files, UNIT_FILE_MOVES);
});

test("reads: a path a test reads at run time follows the file it names, once", () => {
  const root = fixture();
  put(
    root,
    "services/academy/people/src/modules/people/__tests__/reads.test.ts",
    [
      'const api = readFileSync(join(__dirname, "../actions/api.ts"), "utf8");',
      'const rules = readFileSync(join(__dirname, "..", "functions", "rules.ts"), "utf8");',
      'const own = readFileSync(join(__dirname, "../functions/rules.function.ts"), "utf8");',
      'const gone = readFileSync(join(__dirname, "../actions/never-existed.ts"), "utf8");',
      "",
    ].join("\n"),
  );
  execFileSync("git", ["add", "-A"], { cwd: root });
  const plan = buildProductsPlan(root);
  applyProductsPlan(root, plan, { phase: "units" });
  applyProductsPlan(root, plan, { phase: "renames" });
  const file = "services/academorix/people/src/modules/people/__tests__/reads.test.ts";
  assert.match(
    text(root, file),
    /"\.\.\/actions\/api\.ts"/,
    "the renames alone leave the read behind",
  );
  const changed = applyProductsPlan(root, plan, { phase: "reads" }).reads;
  assert.deepEqual(changed, [file]);
  const after = text(root, file);
  assert.match(after, /join\(__dirname, "\.\.\/actions\/api\.action\.ts"\)/);
  assert.match(after, /join\(__dirname, "\.\.", "functions", "rules\.function\.ts"\)/);
  assert.match(
    after,
    /"\.\.\/actions\/never-existed\.ts"/,
    "a path that never existed is left alone",
  );
  assert.deepEqual(applyProductsPlan(root, plan, { phase: "reads" }).reads, []);
});
