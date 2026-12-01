// Academorix file contract:
// Purpose: proves `academorix structure packages-products`: a package changes product folder, src entries go under core/, a strayed root file goes under src/ or assets/, kind suffixes and kind folders follow the standard, a loose test goes into __tests__/, every importer and path string follows, exports maps keep their keys and the second apply changes nothing.
// Boundary: builds a throwaway git repository under the OS temp directory; never touches a real package.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import {
  applyProductMoves,
  commonDir,
  dirMoves,
  fixDistTargets,
  fixLockfile,
  fixWorkspaceGlobs,
  makeMapper,
  pruneEmptyDirs,
  relativeLiteralEdits,
  retargetUnresolved,
  rewriteTokens,
  tsdownEntries,
} from "../../src/core/structure/functions/packages-products-apply.function.mjs";
import {
  appliedState,
  buildProductsPlan,
  kebabOf,
  layoutPath,
  loadProductsConfig,
  mergePlans,
  namePath,
  pendingAdds,
  pendingProductMoves,
} from "../../src/core/structure/functions/packages-products-plan.function.mjs";

const base = mkdtempSync(join(tmpdir(), "packages-products-"));
after(() => rmSync(base, { recursive: true, force: true }));

const cfg = {
  ...loadProductsConfig(),
  homes: { "packages/academorix/ui": "packages/platform/ui" },
  overrides: {},
  dirRenames: {},
  unitFiles: [
    { file: "CHANGELOG.md", kind: "changelog" },
    { file: "LICENSE", kind: "license" },
  ],
  noRewrite: [],
};

const git = (cwd, ...args) => execFileSync("git", args, { cwd, stdio: "pipe" }).toString();
const write = (root, rel, text) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};

test("kebabOf spells a name in lowercase kebab-case", () => {
  assert.equal(kebabOf("LOGO.md"), "logo.md");
  assert.equal(kebabOf("academy__attendance.patch"), "academy-attendance.patch");
  assert.equal(kebabOf("_lib.patch"), "lib.patch");
  assert.equal(kebabOf("README-gen-service.md"), "readme-gen-service.md");
});

test("layoutPath puts every src entry under core/ and strays at the root under src/ or assets/", () => {
  const p = "packages/academorix/demo";
  assert.equal(layoutPath(cfg, p, "src/index.ts"), "src/index.ts");
  assert.equal(layoutPath(cfg, p, "src/names.ts"), "src/core/names.ts");
  assert.equal(layoutPath(cfg, p, "src/http/client.ts"), "src/core/http/client.ts");
  assert.equal(layoutPath(cfg, p, "src/contracts/api.ts"), "src/contracts/api.ts");
  assert.equal(layoutPath(cfg, p, "src/testing/kit.ts"), "src/testing/kit.ts");
  assert.equal(layoutPath(cfg, p, "src/native-env.d.ts"), "src/native-env.d.ts");
  assert.equal(layoutPath(cfg, p, "package.json"), "package.json");
  assert.equal(layoutPath(cfg, p, "pictograms.ts"), "src/core/pictograms.ts");
  assert.equal(layoutPath(cfg, p, "tokens.css"), "assets/css/tokens.css");
  assert.equal(layoutPath(cfg, p, "native-env.d.ts"), "src/native-env.d.ts");
  assert.equal(layoutPath(cfg, p, "css/theme.css"), "assets/css/theme.css");
  assert.equal(layoutPath(cfg, p, "locales/en.json"), "assets/lang/en.json");
  assert.equal(layoutPath(cfg, p, "test/__tests__/a.test.ts"), "__tests__/a.test.ts");
  assert.equal(layoutPath(cfg, p, "test/fixtures.ts"), "src/testing/fixtures.ts");
  assert.equal(layoutPath(cfg, p, "assets/logo.svg"), "assets/logo.svg");
  assert.equal(layoutPath(cfg, p, "scripts/gen.mjs"), "scripts/gen.mjs");
});

test("namePath gives a kind suffix inside a kind folder and a kind folder to a file that names its kind", () => {
  assert.equal(namePath(cfg, "src/core/schemas/branch.ts"), "src/core/schemas/branch.schema.ts");
  assert.equal(
    namePath(cfg, "src/core/schemas/branch.schema.ts"),
    "src/core/schemas/branch.schema.ts",
  );
  assert.equal(namePath(cfg, "src/core/schemas/index.ts"), "src/core/schemas/index.ts");
  assert.equal(
    namePath(cfg, "src/core/check/tidy.function.mjs"),
    "src/core/check/functions/tidy.function.mjs",
  );
  assert.equal(
    namePath(cfg, "src/core/check/functions/tidy.function.mjs"),
    "src/core/check/functions/tidy.function.mjs",
  );
  // a test and a generated file keep their names; generated folders and locale files keep their spelling
  assert.equal(
    namePath(cfg, "src/core/schemas/__tests__/branch.test.ts"),
    "src/core/schemas/__tests__/branch.test.ts",
  );
  assert.equal(
    namePath(cfg, "src/core/generated/encore/front_desk.ts"),
    "src/core/generated/encore/front_desk.ts",
  );
  assert.equal(namePath(cfg, "assets/lang/pt-BR.json"), "assets/lang/pt-BR.json");
  assert.equal(namePath(cfg, "assets/docs/LOGO.md"), "assets/docs/logo.md");
});

test("fixWorkspaceGlobs turns the per-product package globs into one", () => {
  const text = [
    "packages:",
    '  - "apps/*"',
    '  - "packages/figentra/*"',
    '  - "packages/academorix/*"',
    "  # Product packages (product boundaries, ACA-1197): empty until a product's code moves in.",
    '  - "packages/oversight/*"',
    '  - "packages/venue/*"',
    '  - "services"',
    "",
  ].join("\n");
  const out = fixWorkspaceGlobs(text);
  assert.equal(
    out,
    ["packages:", '  - "apps/*"', '  - "packages/*/*"', '  - "services"', ""].join("\n"),
  );
  assert.equal(fixWorkspaceGlobs(out), out);
});

test("fixLockfile renames importers, follows link: targets and keeps the importers sorted", () => {
  const lock = [
    "lockfileVersion: '9.0'",
    "",
    "importers:",
    "",
    "  apps/console:",
    "    dependencies:",
    "      '@academorix/ui':",
    "        specifier: workspace:^",
    "        version: link:../../packages/academorix/ui",
    "",
    "  packages/academorix/ui:",
    "    dependencies:",
    "      '@academorix/brand':",
    "        specifier: workspace:^",
    "        version: link:../brand",
    "",
    "  packages/figentra/audit:",
    "    dependencies: {}",
    "",
    "packages:",
    "",
  ].join("\n");
  const out = fixLockfile(lock, { "packages/academorix/ui": "packages/platform/ui" });
  assert.match(out, /version: link:\.\.\/\.\.\/packages\/platform\/ui/);
  assert.match(out, /^ {2}packages\/platform\/ui:$/m);
  assert.match(out, /version: link:\.\.\/\.\.\/academorix\/brand/);
  assert.ok(out.indexOf("packages/figentra/audit:") < out.indexOf("packages/platform/ui:"));
  assert.equal(fixLockfile(out, { "packages/academorix/ui": "packages/platform/ui" }), out);
});

test("tsdownEntries and commonDir read the build entries; fixDistTargets follows them", () => {
  const tsdown =
    'export default defineConfig({ entry: ["src/index.ts", "src/core/http/index.ts", "!src/**/*.test.ts"] });';
  assert.deepEqual(tsdownEntries(tsdown), ["src/index.ts", "src/core/http/index.ts"]);
  assert.equal(commonDir(["src/index.ts", "src/core/http/index.ts"]), "src");
  assert.equal(commonDir(["src/core/a.ts", "src/core/b.ts"]), "src/core");
  const pkg = JSON.stringify(
    {
      exports: {
        ".": {
          "academorix-source": "./src/index.ts",
          types: "./dist/index.d.mts",
          default: "./dist/index.mjs",
        },
        "./http": {
          "academorix-source": "./src/core/http/index.ts",
          types: "./dist/http/index.d.mts",
          default: "./dist/http/index.mjs",
        },
      },
    },
    null,
    2,
  );
  const out = fixDistTargets(pkg, tsdown);
  assert.match(out, /"\.\/dist\/core\/http\/index\.mjs"/);
  assert.match(out, /"\.\/dist\/index\.mjs"/);
  assert.equal(fixDistTargets(out, tsdown), out);
});

test("dirMoves finds the folders that moved whole; makeMapper maps a file, a moved folder and a home", () => {
  const files = [
    "p/src/http/a.ts",
    "p/src/http/b.ts",
    "p/src/x.ts",
    "p/src/index.ts",
    "p/package.json",
  ];
  const moves = new Map([
    ["p/src/http/a.ts", "p/src/core/http/a.ts"],
    ["p/src/http/b.ts", "p/src/core/http/b.ts"],
    ["p/src/x.ts", "p/src/core/x.ts"],
  ]);
  const dirs = dirMoves(files, moves);
  assert.equal(dirs.get("p/src/http"), "p/src/core/http");
  assert.equal(dirs.has("p/src"), false);
  const map = makeMapper(moves, dirs);
  assert.equal(map("p/src/x.ts"), "p/src/core/x.ts");
  assert.equal(map("p/src/http/new.ts"), "p/src/core/http/new.ts");
  assert.equal(map("p/package.json"), "p/package.json");
});

/** A fixture repository: one package that changes product folder and has every kind of stray, plus an app that reads it. */
function fixture() {
  const root = mkdtempSync(join(base, "repo-"));
  git(root, "init", "-q");
  git(root, "config", "user.email", "t@example.com");
  git(root, "config", "user.name", "t");
  const pkg = "packages/academorix/ui";
  write(root, "LICENSE", "Copyright (c) 2026 Test. All rights reserved.\n");
  write(root, "pnpm-workspace.yaml", 'packages:\n  - "apps/*"\n  - "packages/academorix/*"\n');
  write(
    root,
    `${pkg}/package.json`,
    `${JSON.stringify(
      {
        name: "@academorix/ui",
        exports: {
          ".": {
            "academorix-source": "./src/index.ts",
            types: "./dist/index.d.mts",
            default: "./dist/index.mjs",
          },
          "./web": {
            "academorix-source": "./src/web/index.ts",
            types: "./dist/web/index.d.mts",
            default: "./dist/web/index.mjs",
          },
          "./feedback.css": "./css/feedback.css",
        },
      },
      null,
      2,
    )}\n`,
  );
  write(
    root,
    `${pkg}/tsdown.config.ts`,
    'export default { entry: ["src/index.ts", "src/web/index.ts"] };\n',
  );
  write(
    root,
    `${pkg}/src/index.ts`,
    'export * from "./names";\nexport { notify } from "./web/notify";\n',
  );
  write(root, `${pkg}/src/names.ts`, "export const names = [];\n");
  write(root, `${pkg}/src/web/index.ts`, 'export { notify } from "./notify";\n');
  write(
    root,
    `${pkg}/src/web/notify.ts`,
    'import { names } from "../names";\nexport const notify = names;\n',
  );
  write(
    root,
    `${pkg}/src/web/notify.test.ts`,
    'import { notify } from "./notify";\nimport { expect, test } from "vitest";\ntest("n", () => expect(notify).toEqual([]));\n',
  );
  write(root, `${pkg}/src/schemas/branch.ts`, "export const branch = 1;\n");
  write(
    root,
    `${pkg}/css/feedback.css`,
    '@import "./parts.css";\n.a { background: url("../assets/x.svg"); }\n',
  );
  write(root, `${pkg}/css/parts.css`, ".b {}\n");
  write(root, `${pkg}/assets/x.svg`, "<svg/>\n");
  write(root, `${pkg}/README.md`, "Parts live in `src/web/notify.ts` and `css/feedback.css`.\n");
  write(root, `${pkg}/tsconfig.json`, '{ "include": ["src"] }\n');
  write(
    root,
    "apps/console/styles.css",
    '@import "../../packages/academorix/ui/css/feedback.css";\n',
  );
  write(
    root,
    "apps/console/read.mjs",
    'export const path = "packages/academorix/ui/src/web/notify.ts";\nexport { names } from "../../packages/academorix/ui/src/names";\n',
  );
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "fixture");
  return { root, pkg };
}

test("plan and apply: a package changes folder, src moves under core/, callers follow, a second apply changes nothing", () => {
  const { root } = fixture();
  const plan = buildProductsPlan(root, cfg);
  assert.deepEqual(plan.collisions, []);
  const entry = plan.packages["packages/academorix/ui"];
  assert.equal(entry.home, "packages/platform/ui");
  const to = (from) => entry.moves.find((m) => m.from === `packages/academorix/ui/${from}`)?.to;
  assert.equal(to("src/names.ts"), "packages/platform/ui/src/core/names.ts");
  assert.equal(to("src/web/notify.ts"), "packages/platform/ui/src/core/web/notify.ts");
  assert.equal(
    to("src/schemas/branch.ts"),
    "packages/platform/ui/src/core/schemas/branch.schema.ts",
  );
  assert.equal(to("css/feedback.css"), "packages/platform/ui/assets/css/feedback.css");
  assert.equal(to("src/index.ts"), "packages/platform/ui/src/index.ts");
  assert.deepEqual(entry.adds.map((a) => a.kind).sort(), ["changelog", "license"]);
  assert.equal(appliedState(root, plan), "none");

  const r = applyProductMoves(root, plan, cfg);
  assert.deepEqual(r.broken, []);
  const at = (p) => join(root, p);
  assert.ok(!existsSync(at("packages/academorix/ui/src/names.ts")));
  assert.ok(existsSync(at("packages/platform/ui/src/core/names.ts")));
  // imports follow
  assert.equal(
    readFileSync(at("packages/platform/ui/src/index.ts"), "utf8"),
    'export * from "./core/names";\nexport { notify } from "./core/web/notify";\n',
  );
  assert.match(
    readFileSync(at("packages/platform/ui/src/core/web/notify.ts"), "utf8"),
    /from "\.\.\/names"/,
  );
  // the test sits beside its subject (it already moved with its folder)
  assert.ok(
    existsSync(at("packages/platform/ui/src/core/web/notify.test.ts")) ||
      existsSync(at("packages/platform/ui/src/core/web/__tests__/notify.test.ts")),
  );
  // the exports map keeps its keys, its targets follow, the dist targets follow the entries
  const pkg = JSON.parse(readFileSync(at("packages/platform/ui/package.json"), "utf8"));
  assert.deepEqual(Object.keys(pkg.exports), [".", "./web", "./feedback.css"]);
  assert.equal(pkg.exports["./web"]["academorix-source"], "./src/core/web/index.ts");
  assert.equal(pkg.exports["./web"].default, "./dist/core/web/index.mjs");
  assert.equal(pkg.exports["./feedback.css"], "./assets/css/feedback.css");
  assert.match(
    readFileSync(at("packages/platform/ui/tsdown.config.ts"), "utf8"),
    /"src\/core\/web\/index\.ts"/,
  );
  // CSS and path strings in callers, README prose, the workspace glob
  assert.match(
    readFileSync(at("packages/platform/ui/assets/css/feedback.css"), "utf8"),
    /url\("\.\.\/x\.svg"\)/,
  );
  assert.match(
    readFileSync(at("apps/console/styles.css"), "utf8"),
    /packages\/platform\/ui\/assets\/css\/feedback\.css/,
  );
  const read = readFileSync(at("apps/console/read.mjs"), "utf8");
  assert.match(read, /"packages\/platform\/ui\/src\/core\/web\/notify\.ts"/);
  assert.match(read, /packages\/platform\/ui\/src\/core\/names"/);
  assert.match(
    readFileSync(at("packages/platform/ui/README.md"), "utf8"),
    /`src\/core\/web\/notify\.ts` and `assets\/css\/feedback\.css`/,
  );
  assert.match(readFileSync(at("pnpm-workspace.yaml"), "utf8"), /packages\/\*\/\*/);
  // the unit files were added
  assert.match(readFileSync(at("packages/platform/ui/CHANGELOG.md"), "utf8"), /@academorix\/ui/);
  assert.match(readFileSync(at("packages/platform/ui/LICENSE"), "utf8"), /All rights reserved/);
  // nothing is left to do, and a second apply and a re-plan change nothing
  assert.equal(pendingProductMoves(root, plan).length, 0);
  assert.equal(pendingAdds(root, plan).length, 0);
  assert.equal(appliedState(root, plan), "done");
  const again = applyProductMoves(root, plan, cfg);
  assert.equal(again.moved, 0);
  const replan = buildProductsPlan(root, cfg);
  assert.equal(Object.keys(replan.packages).length, 0);
  assert.deepEqual(mergePlans(plan, replan).packages, plan.packages);
});

test("a file another branch added is placed by the same rules when the plan is merged with the record", () => {
  const { root } = fixture();
  const plan = buildProductsPlan(root, cfg);
  applyProductMoves(root, plan, cfg);
  write(root, "packages/platform/ui/src/late.ts", "export const late = 1;\n");
  git(root, "add", "-A");
  const fresh = buildProductsPlan(root, cfg);
  const merged = mergePlans(plan, fresh);
  const late = Object.values(merged.packages)
    .flatMap((p) => p.moves)
    .find((m) => m.from === "packages/platform/ui/src/late.ts");
  assert.equal(late?.to, "packages/platform/ui/src/core/late.ts");
  assert.equal(appliedState(root, merged), "partial");
});

test("retargetUnresolved keeps a ?raw target meaning the same place from the new folder and leaves code samples alone", () => {
  const unresolved = [
    { file: "packages/a/d/src/x/__tests__/t.ts", spec: "../../../../../../docs/p/register.md?raw" },
    { file: "packages/a/d/src/x/__tests__/t.ts", spec: "../../../../../../docs/missing.md?raw" },
    { file: "packages/a/d/src/x/__tests__/t.ts", spec: "../things" },
    { file: "packages/a/d/src/x/__tests__/t.ts", spec: "@scope/pkg" },
  ];
  const finalOf = (f) => f.replace("/src/x/", "/src/core/x/");
  // the first target moves with its folder, the second stays where it is
  const map = (p) => (p === "docs/p/register.md" ? "docs/q/register.md" : p);
  assert.deepEqual(retargetUnresolved(unresolved, finalOf, map), [
    {
      file: "packages/a/d/src/core/x/__tests__/t.ts",
      spec: "../../../../../../docs/p/register.md?raw",
      next: "../../../../../../../docs/q/register.md?raw",
    },
    {
      file: "packages/a/d/src/core/x/__tests__/t.ts",
      spec: "../../../../../../docs/missing.md?raw",
      next: "../../../../../../../docs/missing.md?raw",
    },
  ]);
  // a file that does not move and whose target does not move keeps its text
  assert.deepEqual(
    retargetUnresolved(
      [{ file: "a/b/c.ts", spec: "../x.css?url" }],
      (f) => f,
      (p) => p,
    ),
    [],
  );
});

test("relativeLiteralEdits rewrites path literals once and never a bare dot, a prefix test or a split", () => {
  const file = "packages/a/p/src/x/t.ts";
  const moved = "packages/a/p/src/core/x/t.ts";
  const text = [
    "const here = dirname(fileURLToPath(import.meta.url));",
    'const root = resolve(here, "..", "..", "..");',
    'const parent = resolve(here, "..");',
    'const parts = name.split(".");',
    'const up = spec.startsWith("..");',
    'const rel = spec.startsWith("./") || spec.startsWith("../");',
    'const json = new URL("../data/new.json", import.meta.url);',
    'const other = resolve(here, "../../x");',
    'const stay = "." + "..";',
  ].join("\n");
  const known = new Set([
    ".",
    "packages",
    "packages/a",
    "packages/a/p",
    "packages/a/p/src",
    "packages/a/p/src/data",
    "packages/a/p/src/x",
    "packages/a/p/x",
    file,
  ]);
  const edits = relativeLiteralEdits({
    files: [file],
    moves: new Map([[file, moved]]),
    map: (p) => (p === file ? moved : p),
    exists: (p) => known.has(p),
    read: () => text,
    abs: (f) => f,
  }).get(file);
  let out = text;
  for (const e of [...edits].sort((a, b) => b.start - a.start))
    out = out.slice(0, e.start) + e.next + out.slice(e.start + e.length);
  assert.equal(
    out,
    [
      "const here = dirname(fileURLToPath(import.meta.url));",
      'const root = resolve(here, "..", "..", "..", "..");',
      'const parent = resolve(here, "..", "..");',
      'const parts = name.split(".");',
      'const up = spec.startsWith("..");',
      'const rel = spec.startsWith("./") || spec.startsWith("../");',
      'const json = new URL("../../data/new.json", import.meta.url);',
      'const other = resolve(here, "../../../x");',
      'const stay = "." + "..";',
    ].join("\n"),
  );
});

test("pruneEmptyDirs removes the folders a move left empty, up to the package folder, and nothing with content", () => {
  const root = mkdtempSync(join(base, "prune-"));
  mkdirSync(join(root, "packages/a/p/src/old/deep"), { recursive: true });
  mkdirSync(join(root, "packages/a/p/src/keep"), { recursive: true });
  writeFileSync(join(root, "packages/a/p/src/keep/file.ts"), "export {};\n");
  const removed = pruneEmptyDirs(root, [
    { from: "packages/a/p/src/old/deep/x.ts" },
    { from: "packages/a/p/src/keep/y.ts" },
  ]);
  assert.equal(removed, 2);
  assert.ok(!existsSync(join(root, "packages/a/p/src/old")));
  assert.ok(existsSync(join(root, "packages/a/p/src/keep/file.ts")));
  assert.ok(existsSync(join(root, "packages/a/p/src")));
  assert.throws(() => pruneEmptyDirs("", []), /no repo root/);
});

test("makeMapper leaves a path alone that already sits below a folder that moved into itself", () => {
  const map = makeMapper(new Map(), new Map([["p/api", "p/api/functions"]]));
  assert.equal(map("p/api/x.mjs"), "p/api/functions/x.mjs");
  assert.equal(map("p/api/functions/x.mjs"), "p/api/functions/x.mjs");
  assert.equal(map("p/api"), "p/api/functions");
});

test("relativeLiteralEdits follows a folder literal that ends with a slash", () => {
  const file = "packages/a/p/test/__tests__/t.ts";
  const moved = "packages/a/p/__tests__/t.ts";
  const text =
    'const root = join(here, "../../../../");\nconst dir = join(here, "../../css/site/");\n';
  const known = new Set([
    ".",
    "packages",
    "packages/a",
    "packages/a/p",
    "packages/a/p/css",
    "packages/a/p/css/site",
    file,
  ]);
  const edits = relativeLiteralEdits({
    files: [file],
    moves: new Map([[file, moved]]),
    map: (p) => (p === file ? moved : p),
    exists: (p) => known.has(p),
    read: () => text,
    abs: (f) => f,
  }).get(file);
  let out = text;
  for (const e of [...edits].sort((a, b) => b.start - a.start))
    out = out.slice(0, e.start) + e.next + out.slice(e.start + e.length);
  assert.equal(
    out,
    'const root = join(here, "../../../");\nconst dir = join(here, "../css/site/");\n',
  );
});

test("rewriteTokens follows the values of a package.json and never its exports keys", () => {
  const root = mkdtempSync(join(base, "tokens-"));
  const pkg = "packages/a/p";
  mkdirSync(join(root, pkg), { recursive: true });
  writeFileSync(
    join(root, pkg, "package.json"),
    JSON.stringify(
      { exports: { "./definitions": { "academorix-source": "./definitions/index.ts" } } },
      null,
      2,
    ),
  );
  const tokenCfg = { noRewrite: [] };
  const relMoves = new Map([["definitions/index.ts", "src/core/definitions/index.ts"]]);
  const relDirs = new Map([["definitions", "src/core/definitions"]]);
  const changed = rewriteTokens(root, tokenCfg, [`${pkg}/package.json`], (p) => p, [
    { oldRoot: pkg, newRoot: pkg, relMoves, relDirs },
  ]);
  assert.deepEqual(changed, [`${pkg}/package.json`]);
  const out = JSON.parse(readFileSync(join(root, pkg, "package.json"), "utf8"));
  assert.deepEqual(Object.keys(out.exports), ["./definitions"]);
  assert.equal(
    out.exports["./definitions"]["academorix-source"],
    "./src/core/definitions/index.ts",
  );
});

test("relativeLiteralEdits follows a repo path joined from separate strings", () => {
  const file = "packages/a/p/__tests__/t.test.mjs";
  const text =
    'const script = join(here, "..", "..", "packages", "a", "p", "src", "x.mjs");\nconst other = join(root, "services", "y", "z");\n';
  const known = new Set([
    "packages",
    "packages/a",
    "packages/a/p",
    "packages/a/p/src",
    "packages/a/p/src/x.mjs",
    file,
  ]);
  const to = "packages/a/p/src/core/functions/x.mjs";
  const edits = relativeLiteralEdits({
    files: [file],
    moves: new Map(),
    map: (p) => (p === "packages/a/p/src/x.mjs" ? to : p),
    exists: (p) => known.has(p),
    read: () => text,
    abs: (f) => f,
  }).get(file);
  let out = text;
  for (const e of [...edits].sort((a, b) => b.start - a.start))
    out = out.slice(0, e.start) + e.next + out.slice(e.start + e.length);
  assert.equal(
    out,
    'const script = join(here, "..", "..", "packages", "a", "p", "src", "core", "functions", "x.mjs");\nconst other = join(root, "services", "y", "z");\n',
  );
});

test("relativeLiteralEdits follows the values of a package.json and leaves its exports keys", () => {
  const file = "packages/a/p/package.json";
  const text =
    '{ "exports": { "./tokens.css": "./tokens.css", "./tokens/*/x.css": "./assets/*/x.css" } }';
  const edits = relativeLiteralEdits({
    files: [file],
    moves: new Map(),
    map: (p) => (p === "packages/a/p/tokens.css" ? "packages/a/p/assets/css/tokens.css" : p),
    exists: (p) => ["packages/a/p/tokens.css", "packages/a/p", "packages/a/p/tokens"].includes(p),
    read: () => text,
    abs: (f) => f,
  }).get(file);
  assert.equal(edits.length, 1);
  assert.equal(edits[0].spec, "./tokens.css");
  assert.equal(edits[0].next, "./assets/css/tokens.css");
  assert.ok(edits[0].start > text.indexOf(":"), "the edit is the value, not the key");
});
