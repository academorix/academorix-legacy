// node --test tools/scripts/product-boundaries.test.mjs
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ALLOWED,
  BASELINE_PATH,
  CROSSING_RULES,
  RULES,
  areasFromDisk,
  baselineFromDisk,
  baselineOf,
  crossingKeys,
  findingsFromDisk,
  ownership,
  parseRunway,
  productFindings,
  renderBaseline,
  runwayFromDisk,
  workspacePackages,
} from "./product-boundaries.mjs";
import { loadTypeScript } from "./lib/handler-facts.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const ts = loadTypeScript(root);

const ROOT_RUNWAY = "version: 2\nproject: x\nproducts: [oversight, vision, venue]\n";
const unit = (name, own, product) =>
  `version: 2\nunit: ${name}\nkind: cloudflare-worker\n${product === undefined ? "" : `product: ${product}\n`}paths:\n  own: [${own.join(", ")}]\n`;

const areas = [
  { prefix: "services/academy/facilities", product: "venue" },
  { prefix: "services/coaching/video-analysis", product: "vision" },
  { prefix: "apps/oversight", product: "oversight" },
  { prefix: "packages/academorix/oversight-api", product: "oversight" },
  { prefix: "packages/academorix/venue", product: "venue" },
];
const services = {
  facilities: "services/academy/facilities",
  "video-analysis": "services/coaching/video-analysis",
  people: "services/academy/people",
};
const packages = {
  "@academorix/venue": "packages/academorix/venue",
  "@academorix/oversight-api": "packages/academorix/oversight-api",
  "@academorix/domain": "packages/academorix/domain",
};
const noRunway = parseRunway(ROOT_RUNWAY, []);
const run = (tree, extra = {}) =>
  productFindings({
    ts,
    runway: noRunway,
    areas,
    services,
    packages,
    files: Object.entries(tree).map(([path, text]) => ({ path, text })),
    ...extra,
  });
const rules = (list) => list.map((f) => f.rule);
const warns = (list) => list.filter((f) => f.severity === "warn");

test("parseRunway reads products, units with and without a product key, and bad YAML", () => {
  const r = parseRunway(ROOT_RUNWAY, [
    {
      file: "apps/oversight/runway.yaml",
      text: unit("oversight", ["apps/oversight"], "oversight"),
    },
    { file: "services/runway.yaml", text: unit("services", ["services/"]) },
    { file: "apps/bad/runway.yaml", text: "unit: [unclosed" },
  ]);
  assert.deepEqual(r.products, ["oversight", "vision", "venue"]);
  assert.deepEqual(
    r.units.map((u) => [u.unit, u.product, u.own]),
    [
      ["oversight", "oversight", ["apps/oversight"]],
      ["services", "", ["services"]],
    ],
  );
  assert.equal(r.problems.length, 1);
  assert.equal(r.problems[0].file, "apps/bad/runway.yaml");
  assert.equal(parseRunway(null, []).products, null);
});

test("ownership: a runway product key wins over the table, then the table, then the folder convention", () => {
  const runway = parseRunway(ROOT_RUNWAY, [
    { file: "services/runway.yaml", text: unit("services", ["services"]) },
    // a unit that claims a folder the table gives to venue: the runway key wins
    { file: "x/runway.yaml", text: unit("x", ["services/academy/facilities"], "vision") },
    {
      file: "apps/oversight/runway.yaml",
      text: unit("oversight", ["apps/oversight"], "oversight"),
    },
  ]);
  const { productOf, known } = ownership({ runway, areas });
  assert.equal(productOf("services/academy/facilities/api.ts"), "vision");
  assert.equal(productOf("services/coaching/video-analysis/a.ts"), "vision");
  assert.equal(productOf("apps/oversight/src/a.ts"), "oversight");
  assert.equal(productOf("services/venue/planner/a.ts"), "venue", "folder convention");
  assert.equal(productOf("packages/oversight/api/src/a.ts"), "oversight", "folder convention");
  assert.equal(productOf("services/academy/people/api.ts"), null);
  // a table prefix matches whole folders only (facilities-extra is not facilities), and the
  // folder convention (services/<product>/) does not apply under academy
  assert.equal(productOf("services/academy/facilities-extra/a.ts"), null);
  assert.ok(known.has("vision"));
});

test("P1 and P2: unknown products are errors, an empty product is core", () => {
  const runway = parseRunway(ROOT_RUNWAY, [
    { file: "apps/a/runway.yaml", text: unit("a", ["apps/a"], "mystery") },
    { file: "apps/b/runway.yaml", text: unit("b", ["apps/b"], "") },
    { file: "apps/c/runway.yaml", text: unit("c", ["apps/c"], "venue") },
  ]);
  const list = run({}, { runway, areas: [...areas, { prefix: "apps/z", product: "ghost" }] });
  assert.deepEqual(rules(list), ["unit-product-unknown", "area-product-unknown"]);
  assert.ok(list.every((f) => f.severity === "error" && f.blocking === false));
  assert.equal(list.find((f) => f.rule === "unit-product-unknown").path, "apps/a/runway.yaml");
});

test("without a root runway file P1 and P2 do not run and one info says so", () => {
  const list = run(
    {},
    {
      runway: parseRunway(null, [
        { file: "apps/a/runway.yaml", text: unit("a", ["apps/a"], "mystery") },
      ]),
    },
  );
  assert.deepEqual(rules(list), ["runway-absent"]);
  assert.equal(list[0].severity, "info");
});

test("a runway file that is not YAML is reported", () => {
  const list = run(
    {},
    { runway: parseRunway(ROOT_RUNWAY, [{ file: "apps/a/runway.yaml", text: "a: [" }]) },
  );
  assert.deepEqual(rules(list), ["runway-unreadable"]);
});

test("X1: oversight and vision may import venue; the other crossings are warnings", () => {
  assert.deepEqual(ALLOWED, { oversight: ["venue"], vision: ["venue"] });
  const list = run({
    "apps/oversight/src/a.ts": 'import { plan } from "@academorix/venue";',
    "services/coaching/video-analysis/a.ts": 'import { x } from "../../academy/facilities/api";',
    "services/academy/facilities/b.ts": 'import { y } from "../../coaching/video-analysis/api";',
    "packages/academorix/venue/src/c.ts": 'import { z } from "@academorix/oversight-api";',
  });
  assert.deepEqual(
    warns(list).map((f) => [f.rule, f.path]),
    [
      ["product-imports-product", "packages/academorix/venue/src/c.ts"],
      ["product-imports-product", "services/academy/facilities/b.ts"],
    ],
  );
});

test("X1: a contracts or connector surface is allowed in any direction", () => {
  const list = run({
    "services/academy/facilities/b.ts":
      'import { y } from "../../coaching/video-analysis/contracts/index";',
    "services/coaching/video-analysis/c.ts":
      'import { y } from "@academorix/oversight-api/contracts";',
  });
  assert.deepEqual(warns(list), []);
});

test("X2: core reads venue through contracts, oversight and vision through a connector", () => {
  const list = run({
    "services/academy/people/a.ts": 'import { a } from "../facilities/api";',
    "services/academy/people/b.ts": 'import { a } from "../facilities/contracts/venue";',
    "services/academy/people/c.ts":
      'import { a } from "../../coaching/video-analysis/contracts/x";',
    "services/academy/people/d.ts": 'import { a } from "@academorix/oversight-api";',
    "packages/academorix/domain/src/e.ts":
      'import { a } from "../../oversight-api/connector-x/node";',
    "apps/console/src/f.tsx": 'import { a } from "@academorix/venue/scene";',
  });
  assert.deepEqual(
    warns(list).map((f) => [f.rule, f.path]),
    [
      ["core-imports-product", "apps/console/src/f.tsx"],
      ["core-imports-product", "services/academy/people/a.ts"],
      ["core-imports-product", "services/academy/people/c.ts"],
      ["core-imports-product", "services/academy/people/d.ts"],
    ],
  );
});

test("a product importing the kernel, or itself, is not a crossing", () => {
  const list = run({
    "apps/oversight/src/a.ts":
      'import { d } from "@academorix/domain"; import { o } from "@academorix/oversight-api"; import "./b";',
    "services/academy/facilities/a.ts":
      'import { t } from "../people/api"; import { u } from "./db";',
  });
  assert.deepEqual(list, []);
});

test("~encore/clients calls and topics across products are info, not warnings", () => {
  const list = run({
    "services/academy/people/a.ts":
      'import { facilities } from "~encore/clients"; import { people } from "~encore/clients";',
    "services/academy/scheduling/b.ts": 'import { topic } from "../facilities/events";',
  });
  assert.deepEqual(rules(list), ["contract-use", "contract-use"]);
  assert.ok(list.every((f) => f.severity === "info"));
});

test("a test file is not read", () => {
  const list = run({
    "services/academy/people/a.test.ts": 'import { a } from "../facilities/api";',
    "services/academy/people/__tests__/b.ts": 'import { a } from "../../facilities/api";',
  });
  assert.deepEqual(list, []);
});

test("X3: the stripe package and a Stripe URL outside the seam are warnings; the seam file is not", () => {
  const list = run({
    "services/money/commerce/stripe.ts":
      'export interface PaymentProvider { name: string }\nfetch(`https://api.stripe.com/v1/${p}`);\nimport S from "stripe";',
    "services/platform/tenancy/billing.ts":
      'const r = await fetch(`https://api.stripe.com/v1/${path}`);\nconst s = "https://files.stripe.com/v1/files";',
    "services/academy/people/pay.ts": 'import Stripe from "stripe";',
    "services/academy/people/doc.ts":
      "// https://api.stripe.com/v1 only in a comment\nconst x = 1;",
  });
  assert.deepEqual(
    warns(list).map((f) => [f.rule, f.path, f.line]),
    [
      ["payment-outside-seam", "services/academy/people/pay.ts", 1],
      ["payment-outside-seam", "services/platform/tenancy/billing.ts", 1],
    ],
    "one crossing per file and kind",
  );
});

test("baseline: a listed crossing is info, a new one is a warning, a gone one is stale info", () => {
  const tree = {
    "services/academy/people/a.ts": 'import { a } from "../facilities/api";',
    "services/academy/people/b.ts": 'import { a } from "../facilities/api";',
  };
  const keys = crossingKeys({
    ts,
    runway: noRunway,
    areas,
    services,
    packages,
    files: Object.entries(tree).map(([path, text]) => ({ path, text })),
  });
  assert.equal(keys.length, 2);
  const baseline = [
    keys[0],
    { rule: "core-imports-product", path: "services/academy/people/gone.ts", target: "venue:x" },
  ];
  const list = run(tree, { baseline });
  assert.deepEqual(
    list.map((f) => [f.rule, f.severity, f.path]),
    [
      ["baseline-stale", "info", BASELINE_PATH],
      ["core-imports-product", "info", "services/academy/people/a.ts"],
      ["core-imports-product", "warn", "services/academy/people/b.ts"],
    ],
  );
  assert.match(list[2].message, /new crossing/);
  assert.ok(list.every((f) => f.blocking === false));
  // with no baseline file every crossing is new
  assert.equal(warns(run(tree, { baseline: null })).length, 2);
});

test("baselineOf is sorted, deduplicated and has no line numbers", () => {
  const rows = [
    { rule: "payment-outside-seam", path: "b.ts", target: "stripe-http" },
    { rule: "core-imports-product", path: "z.ts", target: "venue:x" },
    { rule: "core-imports-product", path: "a.ts", target: "venue:x" },
    { rule: "core-imports-product", path: "a.ts", target: "venue:x" },
    { rule: "contract-use", path: "c.ts", target: "t" },
  ];
  const doc = baselineOf(rows);
  assert.deepEqual(
    doc.crossings.map((c) => `${c.rule} ${c.path}`),
    ["core-imports-product a.ts", "core-imports-product z.ts", "payment-outside-seam b.ts"],
  );
  assert.equal(renderBaseline(doc), renderBaseline(baselineOf([...rows].reverse())));
  assert.ok(renderBaseline(doc).endsWith("}\n"));
});

test("from disk: runway files with and without product keys, the table and the baseline", () => {
  const dir = mkdtempSync(join(tmpdir(), "product-boundaries-"));
  try {
    const put = (rel, text) => {
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      writeFileSync(join(dir, rel), text);
    };
    put("runway.yaml", ROOT_RUNWAY);
    put("apps/oversight/runway.yaml", unit("oversight", ["apps/oversight"], "oversight"));
    put(
      "workers/video-analysis/runway.yaml",
      unit("video", ["workers/video-analysis", "infra/video-analysis"]),
    );
    put("services/runway.yaml", unit("services", ["services"]));
    put("services/academy/people/encore.service.ts", 'new Service("people")');
    put("services/academy/facilities/encore.service.ts", 'new Service("facilities")');
    put("services/academy/people/a.ts", 'import { a } from "../facilities/api";');
    put(
      "workers/video-analysis/src/a.ts",
      'import { a } from "../../../services/academy/people/api";',
    );
    put("apps/oversight/package.json", '{"name":"@academorix/oversight"}');
    put(
      "apps/oversight/src/a.ts",
      'import { a } from "../../../services/coaching/video-analysis/api";',
    );
    put(
      "tools/scripts/data/product-areas.json",
      JSON.stringify({
        areas: [
          { prefix: "services/academy/facilities", product: "venue" },
          { prefix: "workers/video-analysis", product: "vision" },
          { prefix: "services/coaching/video-analysis", product: "vision" },
        ],
      }),
    );
    const runway = runwayFromDisk(dir);
    assert.deepEqual(runway.products, ["oversight", "vision", "venue"]);
    assert.deepEqual(
      runway.units.map((u) => [u.file, u.product]),
      [
        ["apps/oversight/runway.yaml", "oversight"],
        ["services/runway.yaml", ""],
        ["workers/video-analysis/runway.yaml", ""],
      ],
    );
    assert.equal(areasFromDisk(dir).length, 3);
    assert.equal(baselineFromDisk(dir), null);
    assert.deepEqual(workspacePackages(dir), { "@academorix/oversight": "apps/oversight" });
    const first = findingsFromDisk(dir);
    assert.deepEqual(
      warns(first).map((f) => [f.rule, f.path]),
      [
        ["product-imports-product", "apps/oversight/src/a.ts"],
        ["core-imports-product", "services/academy/people/a.ts"],
      ],
    );
    assert.deepEqual(first, findingsFromDisk(dir), "deterministic");
    assert.ok(first.every((f) => f.blocking === false));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the repository itself: deterministic, never blocking, every finding has a known rule", () => {
  const a = findingsFromDisk(root);
  assert.deepEqual(a, findingsFromDisk(root));
  assert.ok(
    a.every(
      (f) => f.blocking === false && RULES.includes(f.rule) && f.check === "product-boundaries",
    ),
  );
  assert.ok(baselineFromDisk(root) !== null, "policy/product-crossings-baseline.json is committed");
  for (const row of baselineFromDisk(root)) assert.ok(CROSSING_RULES.includes(row.rule));
});
