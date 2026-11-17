// node --test tools/scripts/boundaries.test.mjs
import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  RULES,
  boundaryFindings,
  countsByRule,
  importsOf,
  isSourceFile,
  isTopicFile,
  landing,
  packageNameOf,
} from "./boundaries.mjs";
import { loadTypeScript } from "./lib/handler-facts.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const ts = loadTypeScript(root);

// An in-memory tree: two whole-service add-ons (wearables, kiosk), one shared service (finance),
// and core services (people, audit).
const manifests = [
  { id: "wearables", services: [{ name: "wearables", shared: false }] },
  { id: "kiosk", services: [{ name: "kiosk", shared: false }] },
  { id: "payroll", services: [{ name: "finance", shared: true }] },
];
const dirs = {
  wearables: "services/coaching/wearables",
  kiosk: "services/coaching/kiosk",
  finance: "services/money/finance",
  people: "services/academy/people",
  audit: "services/platform/audit",
};
const names = {
  products: ["@academorix/domain", "@academorix/api"],
  apps: ["@academorix/console", "@academorix/backend"],
};
const run = (tree) =>
  boundaryFindings({
    ts,
    manifests,
    dirs,
    files: Object.entries(tree).map(([path, text]) => ({ path, text })),
    names,
  });
const rules = (list) => list.map((f) => f.rule);

test("importsOf reads every import form, with lines and named imports", () => {
  const text = [
    'import { a, b as c } from "x";',
    'import type { T } from "y";',
    'export * from "z";',
    'import fs = require("w");',
    'const m = await import("v");',
    'const r = require("u");',
    '// import nothing from "comment"',
    'const s = "import q from \\"string\\"";',
  ].join("\n");
  const got = importsOf(ts, "a.ts", text);
  assert.deepEqual(
    got.map((i) => [i.spec, i.line]),
    [
      ["x", 1],
      ["y", 2],
      ["z", 3],
      ["w", 4],
      ["v", 5],
      ["u", 6],
    ],
  );
  assert.deepEqual(got[0].names, ["a", "b"]);
  assert.equal(got[2].names, null);
});

test("helpers: package names, landing, topic files, skipped files", () => {
  assert.equal(packageNameOf("@academorix/api/react"), "@academorix/api");
  assert.equal(packageNameOf("zod/v4"), "zod");
  assert.equal(landing("services/a/b/x.ts", "../c/y"), "services/a/c/y");
  assert.equal(landing("services/a/b/x.ts", "services/z/q"), "services/z/q");
  assert.equal(landing("services/a/b/x.ts", "zod"), null);
  assert.ok(isTopicFile("services/platform/audit/events"));
  assert.ok(isTopicFile("services/platform/audit/events.ts"));
  assert.ok(!isTopicFile("services/platform/audit/events-view.ts"));
  assert.ok(isSourceFile("services/a/x.ts"));
  assert.ok(!isSourceFile("services/a/node_modules/x.ts"));
  assert.ok(!isSourceFile("packages/x/generated/y.ts"));
  assert.ok(!isSourceFile("services/a/readme.md"));
});

test("rule a: core importing a whole-service add-on, by path or by client", () => {
  const list = run({
    "services/academy/people/a.ts": 'import { x } from "../../coaching/wearables/events";',
    "services/academy/people/b.ts": 'import { wearables } from "~encore/clients";',
    "services/academy/people/c.ts": 'import { audit } from "~encore/clients";',
    "services/money/finance/d.ts": 'import { y } from "../../coaching/wearables/connect";',
    "services/coaching/wearables/own.ts": 'import { z } from "./connect";',
  });
  assert.deepEqual(rules(list), [
    "core-imports-add-on",
    "core-imports-add-on",
    "core-imports-add-on",
  ]);
  assert.deepEqual(
    list.map((f) => f.path),
    ["services/academy/people/a.ts", "services/academy/people/b.ts", "services/money/finance/d.ts"],
  );
});

test("rule a: a shared service is core, not an add-on", () => {
  const list = run({
    "services/academy/people/a.ts": 'import { p } from "../../money/finance/payroll";',
    "services/academy/people/b.ts": 'import { finance } from "~encore/clients";',
  });
  assert.deepEqual(list, []);
});

test("rule b: an add-on reaches another service by a relative import", () => {
  const list = run({
    "services/coaching/wearables/a.ts": 'import { p } from "../../academy/people/readmodel";',
    "services/coaching/wearables/b.ts": 'import { people } from "~encore/clients";',
    "services/coaching/wearables/c.ts": 'import { t } from "../../platform/audit/events";',
    "services/coaching/wearables/d.ts": 'import { l } from "../../lib/authz";',
    "services/coaching/wearables/e.ts": 'import { l } from "./sub/deep";',
  });
  assert.deepEqual(rules(list), ["add-on-reaches-in"]);
  assert.equal(list[0].path, "services/coaching/wearables/a.ts");
  assert.equal(list[0].severity, "warn");
  assert.equal(list[0].blocking, false);
});

test("rule b: code of a shared service is not held to it", () => {
  const list = run({
    "services/money/finance/a.ts": 'import { p } from "../../academy/people/readmodel";',
  });
  assert.deepEqual(list, []);
});

test("rule c: one add-on imports another, by path or by client", () => {
  const list = run({
    "services/coaching/wearables/a.ts": 'import { k } from "../kiosk/thing";',
    "services/coaching/kiosk/b.ts": 'import { wearables } from "~encore/clients";',
    "services/coaching/kiosk/c.ts": 'import { audit } from "~encore/clients";',
  });
  assert.deepEqual(rules(list), ["add-on-imports-add-on", "add-on-imports-add-on"]);
  assert.deepEqual(
    list.map((f) => f.path),
    ["services/coaching/kiosk/b.ts", "services/coaching/wearables/a.ts"],
  );
  assert.ok(!rules(list).includes("add-on-reaches-in"));
});

test("rule d: a package imports services or apps, by path or by package name", () => {
  const list = run({
    "packages/academorix/api/a.ts": 'import { s } from "../../../services/lib/authz";',
    "packages/academorix/api/b.ts": 'import { c } from "../../../apps/console/src/x";',
    "packages/academorix/api/c.ts": 'import { c } from "@academorix/console/deep";',
    "packages/academorix/api/d.ts": 'import { c } from "@academorix/domain";',
    "apps/console/src/e.ts": 'import { s } from "../../../services/lib/authz";',
  });
  assert.deepEqual(rules(list), [
    "package-imports-app",
    "package-imports-app",
    "package-imports-app",
  ]);
  assert.deepEqual(
    list.map((f) => f.path),
    [
      "packages/academorix/api/a.ts",
      "packages/academorix/api/b.ts",
      "packages/academorix/api/c.ts",
    ],
  );
});

test("rule e: a figentra package imports a product package, severity info", () => {
  const list = run({
    "packages/figentra/audit/a.ts": 'import { D } from "@academorix/domain";',
    "packages/figentra/audit/b.ts": 'import { A } from "@academorix/api/react";',
    "packages/figentra/audit/c.ts": 'import { P } from "../../academorix/domain/src/x";',
    "packages/figentra/audit/d.ts": 'import { z } from "zod"; import { B } from "@academorix/db";',
    "packages/academorix/api/e.ts": 'import { D } from "@academorix/domain";',
  });
  assert.deepEqual(rules(list), [
    "figentra-imports-product",
    "figentra-imports-product",
    "figentra-imports-product",
  ]);
  assert.ok(list.every((f) => f.severity === "info"));
});

test("files outside services and packages, skipped directories and other file types are ignored", () => {
  const list = run({
    "apps/console/a.ts": 'import { s } from "../../services/lib/authz";',
    "packages/figentra/audit/node_modules/x.ts": 'import { D } from "@academorix/domain";',
    "packages/figentra/audit/generated/y.ts": 'import { D } from "@academorix/domain";',
    "packages/figentra/audit/notes.md": 'import { D } from "@academorix/domain";',
  });
  assert.deepEqual(list, []);
});

test("findings are sorted, report-only, and counted per rule", () => {
  const list = run({
    "packages/figentra/audit/b.ts": 'import { D } from "@academorix/domain";',
    "packages/figentra/audit/a.ts": 'import { D } from "@academorix/domain";',
    "services/academy/people/a.ts": 'import { x } from "../../coaching/wearables/events";',
  });
  assert.deepEqual(
    list.map((f) => f.path),
    [
      "packages/figentra/audit/a.ts",
      "packages/figentra/audit/b.ts",
      "services/academy/people/a.ts",
    ],
  );
  assert.ok(list.every((f) => f.check === "boundaries" && f.blocking === false));
  assert.deepEqual(countsByRule(list), {
    "core-imports-add-on": 1,
    "add-on-reaches-in": 0,
    "add-on-imports-add-on": 0,
    "package-imports-app": 0,
    "figentra-imports-product": 2,
  });
  assert.deepEqual(Object.keys(countsByRule([])), RULES);
});
