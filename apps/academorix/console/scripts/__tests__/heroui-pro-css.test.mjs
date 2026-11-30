/** HeroUI Pro CSS for the used components only (src/build/heroui-pro-css.plugin.ts, scripts/heroui-pro-css.mjs). */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import {
  componentImports,
  computeList,
  cssStatements,
  listProblems,
  neededList,
  proClassNames,
  proCssSubset,
  proImports,
} from "../../src/build/heroui-pro-css.plugin.ts";

const consoleDir = fileURLToPath(new URL("../..", import.meta.url));
const script = fileURLToPath(new URL("../heroui-pro-css.mjs", import.meta.url));
const listFile = fileURLToPath(new URL("../../src/build/heroui-pro-css.json", import.meta.url));

// ---- CSS statements and the subset -------------------------------------------------------------

test("statements split at the top level only; braces in strings and comments never count", () => {
  const css = `/*! banner { */@layer a{.x{content:"}"}}.y{color:red}/* } */@property --p{syntax:"*"}@import "z";`;
  assert.deepEqual(cssStatements(css), [
    `@layer a{.x{content:"}"}}`,
    ".y{color:red}",
    `@property --p{syntax:"*"}`,
    `@import "z";`,
  ]);
});

// A compiled sheet shaped like Pro's dist/css/index.css, and its per-component files.
const SHEET = [
  "/*! tailwindcss v4 | MIT License */",
  "@layer properties{@supports (x:y){*,:before{--tw-a:initial;--tw-b:initial}}}",
  "@layer theme{:root{--chart-1:red}}",
  "@layer components{.kpi{display:flex}.kpi__value{color:var(--a)}.shared{gap:1px}.rating{color:gold}@supports (color:color-mix(in lab, red, red)){.rating__star{color:gold}}@keyframes kpi-in{0%{opacity:0}}.orphan{margin:0}}",
  '@property --tw-a{syntax:"*";inherits:false}',
  '@property --tw-b{syntax:"*";inherits:false}',
  "@keyframes enter{0%{opacity:0}}",
].join("");
const FILES = new Map([
  [
    "kpi",
    '/*! tailwindcss */@layer properties{@supports (x:y){*{--tw-a:initial}}}.kpi{display:flex}.kpi__value{color:var(--a)}.shared{gap:1px}@keyframes kpi-in{0%{opacity:0}}@property --tw-a{syntax:"*";inherits:false}@keyframes enter{0%{opacity:0}}',
  ],
  [
    "rating",
    '/*! tailwindcss */@layer properties{@supports (x:y){*{--tw-b:initial}}}.rating{color:gold}@supports (color:color-mix(in lab, red, red)){.rating__star{color:gold}}.shared{gap:1px}@property --tw-b{syntax:"*";inherits:false}',
  ],
]);

test("the subset drops only rules no loaded file holds, and keeps the shared base whole", () => {
  const { css, kept, dropped, unowned } = proCssSubset(SHEET, FILES, ["kpi"]);
  // The base: banner, properties fallbacks, theme tokens, every @property, top-level keyframes.
  assert.ok(css.startsWith("/*! tailwindcss v4 | MIT License */"));
  assert.ok(
    css.includes("@layer properties{@supports (x:y){*,:before{--tw-a:initial;--tw-b:initial}}}"),
  );
  assert.ok(css.includes("@layer theme{:root{--chart-1:red}}"));
  assert.ok(
    css.includes('@property --tw-b{syntax:"*";inherits:false}'),
    "a property only rating uses stays",
  );
  assert.ok(css.includes("@keyframes enter{0%{opacity:0}}"));
  // The component layer: kpi's rules, the rule rating shares with kpi, and the unowned rule.
  assert.ok(
    css.includes(
      "@layer components{.kpi{display:flex}.kpi__value{color:var(--a)}.shared{gap:1px}@keyframes kpi-in{0%{opacity:0}}.orphan{margin:0}}",
    ),
    css,
  );
  assert.ok(!css.includes(".rating{"));
  assert.ok(!css.includes(".rating__star"));
  assert.deepEqual({ kept, dropped, unowned }, { kept: 5, dropped: 2, unowned: 1 });
});

test("the subset keeps the sheet's order and layering (rules stay in @layer components)", () => {
  const { css } = proCssSubset(SHEET, FILES, ["kpi", "rating"]);
  const order = [
    "@layer properties",
    "@layer theme",
    "@layer components",
    "@property --tw-a",
    "@keyframes enter",
  ];
  const at = order.map((s) => css.indexOf(s));
  assert.ok(
    at.every((i, n) => i >= 0 && (n === 0 || i > at[n - 1])),
    `${at}`,
  );
  assert.ok(
    css.includes(
      ".rating{color:gold}@supports (color:color-mix(in lab, red, red)){.rating__star{color:gold}}",
    ),
  );
});

test("the subset refuses to drop a loaded component's rule the sheet lacks", () => {
  const files = new Map(FILES);
  files.set("kpi", `${files.get("kpi")}.kpi__new{color:blue}`);
  assert.throws(() => proCssSubset(SHEET, files, ["kpi"]), /kpi\.css holds a rule .* \.kpi__new/);
  assert.throws(() => proCssSubset(SHEET, FILES, ["nope"]), /no CSS file nope\.css/);
});

// ---- Pro's component graph ---------------------------------------------------------------------

test("Pro's own component imports are read from its minified JS", () => {
  const kpi =
    'import{Card as s}from"@heroui/react";import{composeSlotClassName as i}from"../../utils/compose.js";import{AreaChart as n}from"../area-chart/index.js";import{NumberValue as d}from"../number-value/index.js";import{X}from"../icons.js";import{kpiVariants as h}from"./kpi.styles.js";';
  assert.deepEqual(componentImports([kpi, 'const t=import("../trend-chip/index.js")']), [
    "area-chart",
    "number-value",
    "trend-chip",
  ]);
});

// ---- The console's imports ---------------------------------------------------------------------

const COMPONENTS = new Set([
  "kpi",
  "sheet",
  "segment",
  "area-chart",
  "number-value",
  "rating",
  "data-grid",
]);

test("subpath imports, re-exports, dynamic imports and requires count; type-only imports do not", () => {
  const src = [
    'import { KPI } from "@heroui-pro/react/kpi";',
    "import {\n  Sheet,\n  SheetContent,\n} from '@heroui-pro/react/sheet';",
    'export { Segment } from "@heroui-pro/react/segment";',
    'const Grid = lazy(() => import("@heroui-pro/react/data-grid"));',
    'import type { RatingProps } from "@heroui-pro/react/rating";',
    'export type { AreaChartProps } from "@heroui-pro/react/area-chart";',
    '@import "@heroui-pro/react/css";',
  ].join("\n");
  assert.deepEqual(
    proImports("a.tsx", src, COMPONENTS).map((u) => ("component" in u ? u.component : u.problem)),
    ["kpi", "sheet", "segment", "data-grid"],
  );
  assert.deepEqual(
    proImports("b.ts", 'require("@heroui-pro/react/rating")', COMPONENTS).map((u) => u.component),
    ["rating"],
  );
});

test("a package-root import or an unknown subpath is a problem, never a silent miss", () => {
  const uses = proImports(
    "c.tsx",
    'import { KPI } from "@heroui-pro/react";\nimport { Foo } from "@heroui-pro/react/foo";',
    COMPONENTS,
  );
  assert.equal(uses.length, 2);
  assert.match(uses[0].problem, /package root.*own subpath/);
  assert.match(uses[1].problem, /"@heroui-pro\/react\/foo", which is no Pro component/);
});

test("BEM class names count; a bare block word does not", () => {
  assert.deepEqual(
    proClassNames('<div className="kpi__value rating--large" />', ["kpi", "rating", "sheet"]),
    ["kpi", "rating"],
  );
  assert.deepEqual(proClassNames("a sheet of paper, the rating", ["rating", "sheet"]), []);
  // `trend-chip__x` is not `chip__x`.
  assert.deepEqual(proClassNames('"trend-chip__label"', ["chip"]), []);
});

// ---- The list ----------------------------------------------------------------------------------

const PRO = {
  version: "1.0.0-test",
  css: ["area-chart", "chart-tooltip", "kpi", "number-value", "rating", "sheet", "table"],
  graph: {
    "area-chart": ["chart-tooltip"],
    "chart-tooltip": [],
    kpi: ["area-chart", "number-value"],
    "number-value": [],
    rating: [],
    sheet: [],
  },
};

test("the list follows Pro's own imports transitively, keeps HeroUI patches, and says why", () => {
  const { list, problems } = computeList(PRO, [
    {
      file: "apps/academorix/console/src/a.tsx",
      src: 'import { KPI } from "@heroui-pro/react/kpi";',
    },
    { file: "apps/academorix/console/src/b.tsx", src: '<span className="rating__star" />' },
    // A .ts file naming a class (a selector registry, a test) draws nothing.
    { file: "packages/x/src/map.ts", src: 'const s = ".sheet__content";' },
  ]);
  assert.deepEqual(problems, []);
  assert.deepEqual(list.load, {
    "area-chart": "via kpi",
    "chart-tooltip": "via area-chart",
    kpi: "imported",
    "number-value": "via kpi",
    rating: "class name in apps/academorix/console/src/b.tsx",
    table: "patches a HeroUI part (no Pro component)",
  });
});

test("the check fails when a used component's CSS is missing, or a listed one is unused", () => {
  const files = [{ file: "a.tsx", src: 'import { KPI } from "@heroui-pro/react/kpi";' }];
  const { list: needed } = computeList(PRO, files);
  assert.deepEqual(listProblems(structuredClone(needed), needed), []);

  const missing = structuredClone(needed);
  delete missing.load["number-value"];
  assert.deepEqual(listProblems(missing, needed), [
    "number-value.css is missing from the list (via kpi): its styles would not load",
  ]);

  const extra = structuredClone(needed);
  extra.load.sheet = "imported";
  assert.deepEqual(listProblems(extra, needed), [
    "sheet.css is listed but nothing uses it any more",
  ]);

  const old = { ...structuredClone(needed), version: "0.9.0" };
  assert.match(listProblems(old, needed)[0], /for HeroUI Pro 0\.9\.0, 1\.0\.0-test is installed/);
  assert.match(listProblems(null, needed)[0], /no list/);
});

test("without the payload the check reads the list's record of the same version, and scans workspace packages", () => {
  const root = mkdtempSync(join(tmpdir(), "heroui-pro-css-"));
  const write = (file, text) => {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  try {
    // A token-less install: the Pro package is its stub (package.json only, no dist/css).
    write("stub/package.json", JSON.stringify({ name: "@heroui-pro/react", version: PRO.version }));
    write("pkg/package.json", JSON.stringify({ name: "@x/pkg", dependencies: {} }));
    write("pkg/src/panel.tsx", 'import { Sheet } from "@heroui-pro/react/sheet";');
    write(
      "console/package.json",
      JSON.stringify({
        name: "c",
        dependencies: { "@heroui-pro/react": "catalog:", "@x/pkg": "workspace:^" },
      }),
    );
    write("console/src/a.tsx", 'import { KPI } from "@heroui-pro/react/kpi";');
    mkdirSync(join(root, "console/node_modules/@x"), { recursive: true });
    mkdirSync(join(root, "console/node_modules/@heroui-pro"), { recursive: true });
    symlinkSync(join(root, "stub"), join(root, "console/node_modules/@heroui-pro/react"));
    symlinkSync(join(root, "pkg"), join(root, "console/node_modules/@x/pkg"));
    const consoleRoot = join(root, "console");

    // The list made from the console's own file only: the workspace package's Sheet is missing.
    const { list: recorded } = computeList(PRO, [
      { file: "console/src/a.tsx", src: 'import { KPI } from "@heroui-pro/react/kpi";' },
    ]);
    const needed = neededList(consoleRoot, root, recorded);
    assert.equal(needed.fromPayload, false);
    assert.deepEqual(needed.problems, []);
    assert.deepEqual(listProblems(recorded, needed.list), [
      "sheet.css is missing from the list (imported): its styles would not load",
    ]);

    // Another installed version and no payload to read its graph: regenerate, never guess.
    const stale = neededList(consoleRoot, root, { ...recorded, version: "0.9.0" });
    assert.equal(stale.list, null);
    assert.match(
      stale.problems[0],
      /list is for HeroUI Pro 0\.9\.0, 1\.0\.0-test is installed: regenerate/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// ---- The real list ------------------------------------------------------------------------------

test("the checked-in list is what the console's sources need (`--check` passes)", () => {
  const r = spawnSync(process.execPath, [script, "--check"], { cwd: consoleDir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.match(r.stdout, /HeroUI Pro CSS list up to date/);
});

test("`--check` fails on a list that lost a used component's CSS", () => {
  const dir = mkdtempSync(join(tmpdir(), "heroui-pro-css-"));
  try {
    const list = JSON.parse(readFileSync(listFile, "utf8"));
    const [first] = Object.entries(list.load).find(([, why]) => why === "imported");
    delete list.load[first];
    const copy = join(dir, "list.json");
    writeFileSync(copy, JSON.stringify(list));
    const r = spawnSync(process.execPath, [script, "--check", "--list", copy], {
      cwd: consoleDir,
      encoding: "utf8",
    });
    assert.equal(r.status, 1);
    assert.match(r.stderr, new RegExp(`${first}\\.css is missing from the list \\(imported\\)`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
