import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { toJson } from "../../src/core/functions/structure-plan.function.mjs";
import {
  applyWindowCPlan,
  buildWindowCPlan,
  carveOutReport,
  pendingCount,
  renameEncoreText,
  trackedFiles,
} from "../../src/core/structure/functions/window-c.function.mjs";

const put = (root, rel, text) => {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
};
const get = (root, rel) => readFileSync(join(root, rel), "utf8");
const json = (v) => `${JSON.stringify(v, null, 2)}\n`;

/** A small tree in the Window B layout: two services (one renamed), the shared kit, apps, packages, a worker, CI and docs. */
function fixture(extra = {}) {
  const root = mkdtempSync(join(tmpdir(), "window-c-"));
  const files = {
    "pnpm-workspace.yaml":
      'packages:\n  - "apps/*"\n  - "apps/*/*"\n  - "workers/*/*"\n  - "packages/*/*"\n  - "services"\n\ncatalog:\n  zod: 4.0.0\ncatalogs:\n  stackra:\n    "@stackra/commitlint-config": 0.33.0\n    "@stackra/cli": 0.33.1\n    "@stackra/typescript-config": ^0.32.0\ncatalogMode: strict\n',
    "package.json": json({
      name: "fixture",
      private: true,
      devDependencies: { "@stackra/commitlint-config": "catalog:stackra", turbo: "catalog:build" },
    }),
    ".oxlintrc.jsonc":
      '{\n  "plugins": ["import"],\n  "rules": {\n    "eqeqeq": "warn",\n  },\n}\n',
    "README.md":
      "The desk database: services/desk/front-desk/db.ts. Journeys live in apps/e2e, the venue in packages/venue/venue.\n",
    ".github/workflows/ci.yml":
      'on:\n  push:\n    paths: ["apps/e2e/**", "services/desk/front-desk/**"]\njobs:\n  e2e:\n    steps:\n      - run: pnpm --filter @academorix/e2e test\n',
    "services/package.json": json({ name: "@academorix/backend", private: true }),
    "services/desk/front-desk/encore.service.ts":
      'import { Service } from "encore.dev/service";\nexport default new Service("frontdesk");\n',
    "services/desk/front-desk/db.ts":
      'import { SQLDatabase } from "encore.dev/storage/sqldb";\nexport const db = new SQLDatabase("frontdesk", { migrations: "./migrations" });\n',
    "services/desk/front-desk/events.ts":
      'import { Subscription, Topic } from "encore.dev/pubsub";\nexport const visitLogged = new Topic<{ id: string }>("visit-logged", { deliveryGuarantee: "at-least-once" });\nnew Subscription(visitLogged, "frontdesk-audit", { handler: async () => {} });\n',
    "services/academorix/people/encore.service.ts":
      'import { Service } from "encore.dev/service";\nexport default new Service("people");\n',
    "services/academorix/people/api.ts":
      'import { frontdesk } from "~encore/clients";\nimport { kit } from "../../platform/service-kit/errors";\nexport const list = () => (kit ? frontdesk.list() : null);\n',
    "services/academorix/people/__tests__/api.test.ts":
      'import { vi } from "vitest";\nvi.mock("~encore/clients", () => ({ frontdesk: { list: vi.fn() } }));\n',
    "services/platform/service-kit/errors.ts": "export const kit = 1;\n",
    "services/scripts/test-weights.json": json({
      files: { "desk/front-desk/__tests__/a.test.ts": 1 },
    }),
    "apps/e2e/package.json": json({
      name: "@academorix/e2e",
      private: true,
      dependencies: { "@academorix/venue": "workspace:*" },
    }),
    "apps/e2e/src/lib/util.ts": "export const util = 1;\n",
    "apps/e2e/src/journeys/deep/flow.test.ts":
      'import { util } from "../../lib/util";\nimport { geo } from "../../../../../packages/venue/venue/src/geo";\nvoid util; void geo;\n',
    "apps/academorix/pitch/package.json": json({ name: "@academorix/pitch", private: true }),
    "apps/academorix/docs/package.json": json({ name: "@academorix/docs", private: true }),
    "apps/academorix/docs/src/page.md":
      "See [the desk](../../../../services/desk/front-desk/db.ts).\n",
    "packages/venue/venue/package.json": json({
      name: "@academorix/venue",
      exports: { "./*": "./src/*" },
    }),
    "packages/venue/venue/src/geo.ts": "export const geo = 1;\n",
    "packages/platform/ui/package.json": json({
      name: "@academorix/ui",
      scripts: { lint: "oxlint -c ../../../.oxlintrc.jsonc ." },
    }),
    "packages/platform/ui/src/index.ts": "export const ui = 1;\n",
    "workers/vision/video-analysis/main.py": "print('worker')\n",
    ...extra,
  };
  for (const [rel, text] of Object.entries(files)) put(root, rel, text);
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["add", "-A"], { cwd: root });
  return root;
}

/** A Stackra template checkout with the two root tool files the registry ruling copies. */
function template() {
  const dir = mkdtempSync(join(tmpdir(), "window-c-template-"));
  put(dir, ".oxfmtrc.jsonc", '{ "printWidth": 100 }\n');
  put(dir, "lefthook.yml", "pre-commit:\n  commands: {}\n");
  return dir;
}

/** Every tracked file and its text, to compare a tree before and after a run. */
const snapshot = (root) =>
  Object.fromEntries(
    trackedFiles(root)
      .filter((f) => existsSync(join(root, f)))
      .map((f) => [f, get(root, f)]),
  );

test("the plan is generated from the tree: services by product and area, members by product, workers, renames", () => {
  const root = fixture();
  const plan = buildWindowCPlan(root);
  const moves = Object.fromEntries(plan.units.map((u) => [u.from, u.to]));
  assert.equal(moves["services/desk/front-desk"], "services/academorix/academy/reception");
  assert.equal(moves["services/academorix/people"], "services/academorix/academy/people");
  assert.equal(moves["apps/e2e"], "apps/academorix/journeys");
  assert.equal(moves["apps/academorix/docs"], "apps/academorix/help");
  assert.equal(moves["packages/venue/venue"], "packages/shared/venue-geometry");
  assert.equal(moves["packages/platform/ui"], "packages/shared/ui/core");
  assert.equal(moves["workers/vision/video-analysis"], "workers/academorix/vision-worker");
  assert.deepEqual(
    plan.encoreRenames.map((r) => [r.from, r.to, r.clientFrom, r.clientTo]),
    [["frontdesk", "reception", "frontdesk", "reception"]],
  );
  assert.deepEqual(
    plan.packageRenames.map((r) => [r.from, r.to]),
    [
      ["@academorix/docs", "@academorix/help"],
      ["@academorix/e2e", "@academorix/journeys"],
      ["@academorix/venue", "@academorix/venue-geometry"],
    ],
  );
  assert.deepEqual(
    plan.gated.map((g) => g.from),
    ["services/platform/service-kit"],
  );
  assert.deepEqual(
    plan.leaves.map((l) => l.from),
    ["apps/academorix/pitch"],
  );
  assert.deepEqual(plan.resources.reception, {
    database: ["frontdesk"],
    subscription: ["frontdesk-audit"],
    topic: ["visit-logged"],
  });
  assert.deepEqual(
    plan.subscriptions.map((s) => [s.subscription, s.forced]),
    [["frontdesk-audit", false]],
  );
  assert.equal(plan.unplaced.length + plan.conflicts.length, 0);
});

test("--apply makes the tree the plan describes, and the plan of the result is the committed plan", () => {
  const root = fixture();
  const tpl = template();
  const plan = buildWindowCPlan(root);
  applyWindowCPlan(root, plan, { template: tpl });
  for (const u of plan.units) {
    assert.ok(!existsSync(join(root, u.from)), `${u.from} is gone`);
    assert.ok(existsSync(join(root, u.to)), `${u.to} is there`);
  }
  assert.ok(
    existsSync(join(root, "services/platform/service-kit/errors.ts")),
    "the gated kit stays",
  );
  assert.ok(
    existsSync(join(root, "apps/academorix/pitch/package.json")),
    "pitch is exported, never deleted",
  );

  const svc = "services/academorix/academy/reception";
  assert.match(get(root, `${svc}/encore.service.ts`), /new Service\("reception"\)/);
  assert.match(
    get(root, `${svc}/db.ts`),
    /new SQLDatabase\("frontdesk"/,
    "the database keeps its name",
  );
  const api = get(root, "services/academorix/academy/people/api.ts");
  assert.match(api, /import \{ reception as frontdesk \} from "~encore\/clients"/);
  assert.match(api, /"\.\.\/\.\.\/\.\.\/platform\/service-kit\/errors"/);
  assert.match(
    get(root, "services/academorix/academy/people/__tests__/api.test.ts"),
    /\{ reception: \{ list/,
  );

  assert.match(get(root, "README.md"), /services\/academorix\/academy\/reception\/db\.ts/);
  assert.match(
    get(root, "README.md"),
    /apps\/academorix\/journeys, the venue in packages\/shared\/venue-geometry/,
  );
  const ci = get(root, ".github/workflows/ci.yml");
  assert.match(
    ci,
    /"apps\/academorix\/journeys\/\*\*", "services\/academorix\/academy\/reception\/\*\*"/,
  );
  assert.match(ci, /--filter @academorix\/journeys test/);
  assert.match(
    get(root, "apps/academorix/help/src/page.md"),
    /\(\.\.\/\.\.\/\.\.\/\.\.\/services\/academorix\/academy\/reception\/db\.ts\)/,
  );
  assert.match(
    get(root, "services/scripts/test-weights.json"),
    /"academorix\/academy\/reception\/__tests__\/a\.test\.ts"/,
  );

  const journeys = JSON.parse(get(root, "apps/academorix/journeys/package.json"));
  assert.equal(journeys.name, "@academorix/journeys");
  assert.deepEqual(journeys.imports, { "#*": "./src/*" });
  assert.ok(journeys.dependencies["@academorix/venue-geometry"]);
  const flow = get(root, "apps/academorix/journeys/src/journeys/deep/flow.test.ts");
  assert.match(flow, /from "#lib\/util"/);
  assert.match(flow, /from "@academorix\/venue-geometry\/geo"/);
  assert.equal(
    JSON.parse(get(root, "packages/shared/ui/core/package.json")).scripts.lint,
    "oxlint -c ../../../../.oxlintrc.jsonc .",
  );
  assert.match(
    get(root, "pnpm-workspace.yaml"),
    /- "packages\/shared\/ui\/\*"\n {2}- "packages\/shared\/integrations\/\*"\n\ncatalog/,
  );
  assert.match(
    get(root, ".oxlintrc.jsonc"),
    /Window C \(ACA-2975\)[\s\S]*"no-restricted-imports"[\s\S]*"eqeqeq"/,
  );

  // registry ruling: presets pinned exactly, root devDependencies from the catalog, oxlint extends the preset, root files copied
  const ws = get(root, "pnpm-workspace.yaml");
  for (const name of ["commitlint", "oxlint", "tsdown", "typescript", "vitest"])
    assert.match(ws, new RegExp(`\\n {4}"@stackra/${name}-config": 0\\.33\\.0\\n`));
  assert.match(ws, /"@stackra\/cli": 0\.33\.1\n/, "the CLI is never taken from the registry");
  assert.doesNotMatch(ws, /\^0\.32/);
  const dev = JSON.parse(get(root, "package.json")).devDependencies;
  assert.deepEqual(Object.keys(dev), [
    "@stackra/commitlint-config",
    "@stackra/oxlint-config",
    "@stackra/tsdown-config",
    "@stackra/typescript-config",
    "@stackra/vitest-config",
    "turbo",
  ]);
  assert.equal(dev["@stackra/vitest-config"], "catalog:stackra");
  assert.match(
    get(root, ".oxlintrc.jsonc"),
    /^\{\n {2}"extends": \["\.\/node_modules\/@stackra\/oxlint-config\/src\/boundaries\.jsonc"\],\n/,
  );
  assert.equal(get(root, ".oxfmtrc.jsonc"), get(tpl, ".oxfmtrc.jsonc"));
  assert.equal(get(root, "lefthook.yml"), get(tpl, "lefthook.yml"));

  assert.equal(
    toJson(buildWindowCPlan(root, plan)),
    toJson(plan),
    "plan of the result == committed plan",
  );
  assert.equal(pendingCount(root, plan, { template: tpl }), 0);
});

test("a climbing import resolves file before folder index, as TypeScript does", () => {
  const root = fixture({
    "packages/platform/ui/src/util/preferences.tsx": "export const p = 1;\n",
    "packages/platform/ui/src/util/preferences/picker.tsx": "export const q = 1;\n",
    "packages/platform/ui/src/util/kit/index.ts": "export const k = 1;\n",
    "packages/platform/ui/src/util/bare/a.ts": "export const a = 1;\n",
    "packages/platform/ui/src/sections/deep/cards.tsx":
      'import { p } from "../../util/preferences";\nimport { k } from "../../util/kit";\nimport { a } from "../../util/bare";\nvoid p; void k; void a;\n',
  });
  const result = applyWindowCPlan(root, buildWindowCPlan(root), { template: template() });
  const cards = get(root, "packages/shared/ui/core/src/sections/deep/cards.tsx");
  assert.match(cards, /from "#util\/preferences"/, "the file wins over the folder");
  assert.match(cards, /from "#util\/kit\/index"/, "a folder with an index keeps /index");
  assert.match(cards, /from "\.\.\/\.\.\/util\/bare"/, "a folder with no index is left as it was");
  assert.ok(
    result.imports.unresolved.some((u) => u.endsWith("../../util/bare (a folder with no index)")),
    "and reported",
  );
});

test("applying twice is a no-op", () => {
  const root = fixture();
  const tpl = template();
  const plan = buildWindowCPlan(root);
  applyWindowCPlan(root, plan, { template: tpl });
  const once = snapshot(root);
  const result = applyWindowCPlan(root, plan, { template: tpl });
  assert.deepEqual(snapshot(root), once);
  assert.deepEqual(result.registry, []);
  assert.deepEqual(result.template, []);
  assert.equal(result.units, null);
  assert.deepEqual(result.packages, []);
  assert.deepEqual(result.encore, []);
  assert.deepEqual(result.globs, []);
  assert.equal(result.lint, false);
  assert.deepEqual(result.imports.rewritten, []);
  assert.deepEqual(result.imports.manifests, []);
});

test("a change to an Encore resource name fails the apply", () => {
  const root = fixture({
    "services/desk/front-desk/storage.ts":
      'import { Bucket } from "encore.dev/storage/objects";\nexport const uploads = new Bucket("services/desk/front-desk/uploads", { public: false });\n',
  });
  const plan = buildWindowCPlan(root);
  assert.deepEqual(plan.resources.reception.bucket, ["services/desk/front-desk/uploads"]);
  const before = snapshot(root);
  assert.throws(
    () => applyWindowCPlan(root, plan),
    /an Encore resource name would change[\s\S]*nothing was written[\s\S]*bucket "services\/desk\/front-desk\/uploads" disappears/,
  );
  assert.deepEqual(snapshot(root), before, "the tree is untouched");
});

test("Encore renames touch the service, client bindings and mocks only, never a string", () => {
  const renames = [
    { from: "frontdesk", to: "reception", clientFrom: "frontdesk", clientTo: "reception" },
  ];
  const text =
    'import { frontdesk, people as p } from "~encore/clients";\nvi.mock("~encore/clients", () => ({ frontdesk }));\nconst name = "frontdesk";\n';
  const next = renameEncoreText("a.ts", text, renames);
  assert.equal(
    next,
    'import { reception as frontdesk, people as p } from "~encore/clients";\nvi.mock("~encore/clients", () => ({ reception: frontdesk }));\nconst name = "frontdesk";\n',
  );
  assert.equal(renameEncoreText("a.ts", next, renames), next, "idempotent");
});

test("the carve-out report lists cross-product edges the layout makes illegal", () => {
  const root = fixture({
    "apps/oversight/oversight/package.json": json({ name: "@academorix/oversight" }),
    "apps/oversight/oversight/src/main.ts": 'import { geo } from "@academorix/e2e/x";\nvoid geo;\n',
  });
  const report = carveOutReport(root, buildWindowCPlan(root));
  assert.deepEqual(
    report.illegalEdges.map((e) => [e.from, e.to, e.fromProduct, e.toProduct]),
    [["@academorix/oversight", "@academorix/e2e", "oversight", "academorix"]],
  );
});
