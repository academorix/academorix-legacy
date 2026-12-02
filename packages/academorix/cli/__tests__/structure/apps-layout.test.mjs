// Academorix file contract:
// Purpose: proves `academorix structure apps`: the planner sends each file to the folder of its kind, gives a flat component its own folder, puts tests in __tests__ beside their subject, keeps framework paths, and plans nothing on a tree already in place; apply moves with git, rewrites imports, `new URL` paths, path joins, CSS paths and exact string paths, applies fixups once, and a second run changes nothing.
// Boundary: builds throwaway repositories under the OS temp directory; never touches a real app.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/repo-layout.md (section 4)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import {
  aliasSpecPairs,
  applyApp,
  cssRefs,
  folderRenames,
  escapedSpecPairs,
  pendingFixups,
  pendingMoves,
  pendingRegenerations,
  replaceEscapedSpecs,
  replaceFolderPaths,
  replaceQuotedSpecs,
  replacePathTokens,
  rewriteRelativeRefs,
  runRegeneration,
  literalRefs,
  rootRefs,
  withoutOverlaps,
  urlRefs,
} from "../../src/core/structure/functions/apps-apply.function.mjs";
import { readLayout } from "../../src/core/commands/structure/apps.command.mjs";
import {
  buildAppsPlan,
  kindOf,
  planApp,
  stemOf,
  subjectOf,
  typesOnly,
} from "../../src/core/structure/functions/apps-plan.function.mjs";

const base = mkdtempSync(join(tmpdir(), "apps-layout-"));
after(() => rmSync(base, { recursive: true, force: true }));
let n = 0;

test("stemOf drops extensions and companion suffixes", () => {
  assert.equal(stemOf("code-field.tsx"), "code-field");
  assert.equal(stemOf("code-field.css"), "code-field");
  assert.equal(stemOf("code-field.props.ts"), "code-field");
  assert.equal(stemOf("code-field.test.tsx"), "code-field");
  assert.equal(stemOf("qrcode.d.ts"), "qrcode");
});

test("kindOf: names first, then the text", () => {
  assert.equal(kindOf("qrcode.d.ts"), "types");
  assert.equal(kindOf("styles.css"), "styles");
  assert.equal(kindOf("en.json"), "constants");
  assert.equal(kindOf("use-now.ts"), "hooks");
  assert.equal(kindOf("types.ts"), "types");
  assert.equal(
    kindOf(
      "theme-store.ts",
      "const listeners = new Set();\nexport const subscribe = (l) => listeners.add(l);",
    ),
    "stores",
  );
  assert.equal(kindOf("file-store.ts", "export async function readFile() {}"), "functions");
  assert.equal(
    kindOf("tours.ts", 'import { create } from "zustand";\nexport const t = create(() => ({}));'),
    "stores",
  );
  assert.equal(kindOf("ai-switch-strings.ts"), "constants");
  assert.equal(kindOf("boot-academy.ts"), "boot");
  assert.equal(
    kindOf("theme.tsx", "export function ThemeProvider() { return null; }"),
    "components",
  );
  assert.equal(kindOf("shape.ts", "export type Shape = { a: 1 };\nexport interface B {}"), "types");
  assert.equal(kindOf("price.ts", "export const price = 1;"), "functions");
  assert.equal(kindOf("fmt.tsx", "export const fmt = (x: number) => x;"), "functions");
});

test("typesOnly sees value exports", () => {
  assert.equal(typesOnly("export type A = 1;"), true);
  assert.equal(typesOnly("export type A = 1;\nexport const b = 2;"), false);
  assert.equal(typesOnly("export { type A } from './a';"), true);
  assert.equal(typesOnly("export { a } from './a';"), false);
  assert.equal(typesOnly("const a = 1;"), false);
});

test("subjectOf finds the file beside a test or above __tests__", () => {
  const files = new Set(["src/lib/a.ts", "src/lib/b.tsx"]);
  assert.equal(subjectOf("src/lib/a.test.ts", files), "src/lib/a.ts");
  assert.equal(subjectOf("src/lib/__tests__/b.test.tsx", files), "src/lib/b.tsx");
  assert.equal(subjectOf("src/lib/c.test.ts", files), null);
});

const VITE = {
  rules: [
    { from: "src/", kind: "loose" },
    { from: "src/lib/", kind: "lib" },
    { from: "src/components/", kind: "components" },
    { from: "src/walkthroughs/", kind: "module", name: "walkthroughs" },
  ],
  entries: ["src/main.tsx"],
  testsInto: ["scripts/"],
};
const TEXTS = {
  "src/lib/theme.tsx": "export function ThemeProvider() { return null; }",
  "src/lib/types.ts": "export type A = 1;",
  "src/lib/data/store.ts":
    'import { create } from "zustand";\nexport const useData = create(() => ({}));',
};
const FILES = [
  "index.html",
  "package.json",
  "scripts/check.mjs",
  "scripts/check.test.mjs",
  "src/main.tsx",
  "src/app.tsx",
  "src/styles.css",
  "src/env-flag.d.ts",
  "src/lib/price.ts",
  "src/lib/price.test.ts",
  "src/lib/use-now.ts",
  "src/lib/theme.tsx",
  "src/lib/types.ts",
  "src/lib/data/sql.ts",
  "src/lib/data/store.ts",
  "src/lib/__tests__/orphan.test.ts",
  "src/components/panel.tsx",
  "src/components/panel.css",
  "src/components/panel.test.tsx",
  "src/components/index.ts",
  "src/components/dashboard/home.tsx",
  "src/components/dashboard/home.test.tsx",
  "src/walkthroughs/model.ts",
  "src/walkthroughs/guide.tsx",
];

test("planApp sends every file to the folder of its kind and tests beside their subject", () => {
  const read = (rel) =>
    TEXTS[rel] ??
    (rel.endsWith("guide.tsx") ? "export function Guide() {}" : "export const x = 1;");
  const { moves } = planApp(VITE, FILES, read);
  const to = Object.fromEntries(moves.map((m) => [m.from, m.to]));
  assert.equal(to["src/main.tsx"], undefined, "an entry stays");
  assert.equal(to["index.html"], undefined, "a framework file stays");
  assert.equal(to["src/app.tsx"], "src/functions/app.tsx");
  assert.equal(to["src/styles.css"], "src/styles/styles.css");
  assert.equal(to["src/env-flag.d.ts"], "src/types/env-flag.d.ts");
  assert.equal(to["src/lib/price.ts"], "src/functions/price.ts");
  assert.equal(to["src/lib/price.test.ts"], "src/functions/__tests__/price.test.ts");
  assert.equal(to["src/lib/use-now.ts"], "src/hooks/use-now.ts");
  assert.equal(to["src/lib/theme.tsx"], "src/components/theme/theme.tsx");
  assert.equal(to["src/lib/types.ts"], "src/types/types.ts");
  assert.equal(to["src/lib/data/sql.ts"], "src/functions/data/sql.ts");
  assert.equal(to["src/lib/data/store.ts"], "src/stores/data/store.ts");
  assert.equal(to["src/lib/__tests__/orphan.test.ts"], "src/functions/__tests__/orphan.test.ts");
  assert.equal(to["src/components/panel.tsx"], "src/components/panel/panel.tsx");
  assert.equal(to["src/components/panel.css"], "src/components/panel/panel.css");
  assert.equal(
    to["src/components/panel.test.tsx"],
    "src/components/panel/__tests__/panel.test.tsx",
  );
  assert.equal(to["src/components/index.ts"], undefined, "the barrel stays");
  assert.equal(to["src/components/dashboard/home.tsx"], undefined, "a component folder stays");
  assert.equal(
    to["src/components/dashboard/home.test.tsx"],
    "src/components/dashboard/__tests__/home.test.tsx",
  );
  assert.equal(to["src/walkthroughs/model.ts"], "src/functions/walkthroughs/model.ts");
  assert.equal(to["src/walkthroughs/guide.tsx"], "src/components/walkthroughs/guide.tsx");
  assert.equal(to["scripts/check.test.mjs"], "scripts/__tests__/check.test.mjs");
  assert.equal(to["scripts/check.mjs"], undefined);
});

test("planApp plans nothing on a tree already in place", () => {
  const read = (rel) => TEXTS[rel] ?? "export const x = 1;";
  const first = planApp(VITE, FILES, read);
  const map = new Map(first.moves.map((m) => [m.from, m.to]));
  const moved = FILES.map((f) => map.get(f) ?? f);
  const texts = Object.fromEntries(Object.entries(TEXTS).map(([k, v]) => [map.get(k) ?? k, v]));
  const second = planApp(VITE, moved, (rel) => texts[rel] ?? "export const x = 1;");
  assert.deepEqual(second.moves, []);
});

test("planApp keeps the first file at a taken place and sends a later lib file to functions/", () => {
  const cfg = {
    rules: [
      { from: "lib/", kind: "lib" },
      { from: "components/", kind: "components" },
    ],
    src: "src",
  };
  const files = ["components/theme.tsx", "lib/theme.tsx"];
  const { moves, notes } = planApp(cfg, files, () => "export function Theme() {}");
  const to = Object.fromEntries(moves.map((m) => [m.from, m.to]));
  assert.equal(to["components/theme.tsx"], "src/components/theme/theme.tsx");
  assert.equal(to["lib/theme.tsx"], "src/functions/theme.tsx");
  assert.equal(notes.length, 1);
});

test("planApp: file and assets rules, a tests folder renamed once, a rule with its own src", () => {
  const cfg = {
    rules: [
      { from: "structure.ts", kind: "file", to: "src/functions/structure.ts" },
      { from: "tests/", kind: "assets", to: "__tests__" },
      { from: "worker/src/", kind: "loose", src: "worker/src" },
    ],
    entries: ["worker/src/index.ts"],
  };
  const files = [
    "structure.ts",
    "structure-two.ts",
    "tests/helpers.mjs",
    "tests/plugin.test.mjs",
    "tests/harness/smoke.php",
    "worker/src/index.ts",
    "worker/src/jwt.ts",
  ];
  const to = Object.fromEntries(
    planApp(cfg, files, () => "export const x = 1;").moves.map((m) => [m.from, m.to]),
  );
  assert.equal(to["structure.ts"], "src/functions/structure.ts");
  assert.equal(to["structure-two.ts"], undefined);
  assert.equal(to["tests/helpers.mjs"], "__tests__/helpers.mjs");
  assert.equal(to["tests/plugin.test.mjs"], "__tests__/plugin.test.mjs");
  assert.equal(to["tests/harness/smoke.php"], "__tests__/harness/smoke.php");
  assert.equal(to["worker/src/index.ts"], undefined);
  assert.equal(to["worker/src/jwt.ts"], "worker/src/functions/jwt.ts");
});

test("rewriteRelativeRefs maps new URL, template prefixes and path joins from the old folder to the new", () => {
  const repo = join(base, `refs${(n += 1)}`);
  mkdirSync(join(repo, "src/functions"), { recursive: true });
  mkdirSync(join(repo, "scripts/__tests__"), { recursive: true });
  writeFileSync(join(repo, "src/functions/a.ts"), "");
  const text =
    'const here = dirname(fileURLToPath(import.meta.url));\nreadFileSync(new URL("../src/lib/a.ts", import.meta.url));\nnew URL(`../src/${p}`, import.meta.url);\njoin(import.meta.dirname, "..", "..");\njoin(here, "..", "src");\n';
  const newOf = (abs) =>
    abs === join(repo, "src/lib/a.ts") ? join(repo, "src/functions/a.ts") : undefined;
  const r = rewriteRelativeRefs(
    text,
    urlRefs,
    join(repo, "scripts"),
    join(repo, "scripts/__tests__"),
    newOf,
  );
  assert.match(r.text, /new URL\("\.\.\/\.\.\/src\/functions\/a\.ts", import\.meta\.url\)/);
  assert.match(r.text, /new URL\(`\.\.\/\.\.\/src\/\$\{p\}`, import\.meta\.url\)/);
  assert.match(r.text, /join\(import\.meta\.dirname, "\.\.", "\.\.", "\.\."\)/);
  assert.match(r.text, /join\(here, "\.\.", "\.\.", "src"\)/);
  assert.equal(r.changed, 4);
});

test("rewriteRelativeRefs maps a root written inline as dirname(fileURLToPath(import.meta.url))", () => {
  const repo = join(base, `refs${(n += 1)}`);
  mkdirSync(join(repo, "scripts/__tests__"), { recursive: true });
  const text =
    'const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");\nconst PUB = join(dirname(fileURLToPath(import.meta.url)), "../public");\n';
  mkdirSync(join(repo, "public"), { recursive: true });
  const r = rewriteRelativeRefs(
    text,
    urlRefs,
    join(repo, "scripts"),
    join(repo, "scripts/__tests__"),
    () => undefined,
  );
  assert.match(r.text, /resolve\(dirname\(fileURLToPath\(import\.meta\.url\)\), "\.\.", "\.\."\)/);
  assert.match(
    r.text,
    /join\(dirname\(fileURLToPath\(import\.meta\.url\)\), "\.\.", "\.\.", "public"\)/,
  );
  assert.equal(r.changed, 2);
});

test('rootRefs maps segments joined to a root variable from that root, and new URL("..") is mapped', () => {
  const repo = join(base, `refs${(n += 1)}`);
  mkdirSync(join(repo, "scripts/__tests__"), { recursive: true });
  mkdirSync(join(repo, "src/components/panel"), { recursive: true });
  writeFileSync(join(repo, "src/components/panel/panel.tsx"), "");
  const text =
    'const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");\nreadFileSync(join(app, "components", "panel.tsx"));\nresolve(app, "README.md");\nconst up = fileURLToPath(new URL("..", import.meta.url));\njoin(up, "components/panel.tsx");\nnew URL(".", import.meta.url);\njoin(app, "components", name);\nnew URL(`../README-${lang}.md`, import.meta.url);\nconst top = new URL("..", import.meta.url).pathname;\njoin(top, "components/panel.tsx");\n';
  writeFileSync(join(repo, "README.md"), "");
  const newOf = (abs) =>
    abs === join(repo, "components/panel.tsx")
      ? join(repo, "src/components/panel/panel.tsx")
      : undefined;
  const oldDir = join(repo, "scripts");
  const r = rewriteRelativeRefs(
    text,
    (t) => [...urlRefs(t), ...rootRefs(t, oldDir, newOf)],
    oldDir,
    join(repo, "scripts/__tests__"),
    newOf,
  );
  assert.match(r.text, /resolve\(dirname\(fileURLToPath\(import\.meta\.url\)\), "\.\.", "\.\."\)/);
  assert.match(r.text, /join\(app, "src", "components", "panel", "panel\.tsx"\)/);
  assert.match(r.text, /resolve\(app, "README\.md"\)/);
  assert.match(
    r.text,
    /new URL\("\.\.\/\.\.\/", import\.meta\.url\)|new URL\("\.\.\/\.\.", import\.meta\.url\)/,
  );
  assert.match(r.text, /join\(up, "src", "components", "panel", "panel\.tsx"\)/);
  assert.match(r.text, /new URL\("\.", import\.meta\.url\)/);
  assert.match(r.text, /join\(app, "components", name\)/);
  assert.match(
    r.text,
    /new URL\(`\.\.\/\.\.\/README-\$\{lang\}\.md`, import\.meta\.url\)|new URL\(`\.\.\/\.\.\/README-/,
  );
  assert.match(r.text, /join\(top, "src", "components", "panel", "panel\.tsx"\)/);
  assert.equal(r.changed, 7);
});

test("literalRefs maps bare path strings from the one base they name, never import specifiers", () => {
  const repo = join(base, `refs${(n += 1)}`);
  mkdirSync(join(repo, "src/functions/__tests__"), { recursive: true });
  mkdirSync(join(repo, "src/components/panel"), { recursive: true });
  writeFileSync(join(repo, "src/components/panel/panel.tsx"), "");
  writeFileSync(join(repo, "src/app.tsx"), "");
  const moved = new Map([
    [join(repo, "src/components/panel.tsx"), join(repo, "src/components/panel/panel.tsx")],
    [join(repo, "src/lib/x.test.ts"), join(repo, "src/functions/__tests__/x.test.ts")],
  ]);
  const back = new Map([...moved].map(([a, b]) => [b, a]));
  const newOf = (abs) => moved.get(abs);
  const oldExists = (abs) => moved.has(abs) || (existsSync(abs) && !back.has(abs));
  const text =
    'import { a } from "../app.tsx";\nconst read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");\nread("../app.tsx");\nread("../components/panel.tsx");\nconst at = (p) => new URL(`../${p}`, import.meta.url);\nat("components/panel.tsx");\nread("../nowhere/x.ts");\n';
  const oldDir = join(repo, "src/lib");
  const newDir = join(repo, "src/functions/__tests__");
  const refs = (t) =>
    withoutOverlaps([
      ...urlRefs(t),
      ...rootRefs(t, oldDir, newOf),
      ...literalRefs(t, oldDir, newDir, newOf, oldExists),
    ]);
  const r = rewriteRelativeRefs(text, refs, oldDir, newDir, newOf);
  assert.match(r.text, /import \{ a \} from "\.\.\/app\.tsx"/);
  assert.match(r.text, /read\("\.\.\/\.\.\/app\.tsx"\)/);
  assert.match(r.text, /read\("\.\.\/\.\.\/components\/panel\/panel\.tsx"\)/);
  assert.match(r.text, /new URL\(`\.\.\/\.\.\/\$\{p\}`/);
  assert.match(r.text, /at\("components\/panel\/panel\.tsx"\)/);
  assert.match(r.text, /read\("\.\.\/nowhere\/x\.ts"\)/);
});

test("rootRefs follows a reader helper and maps a folder plus a built part only when the folder moved whole", () => {
  const repo = join(base, `refs${(n += 1)}`);
  mkdirSync(join(repo, "scripts/__tests__"), { recursive: true });
  mkdirSync(join(repo, "src/components/site"), { recursive: true });
  mkdirSync(join(repo, "src/functions"), { recursive: true });
  writeFileSync(join(repo, "src/components/site/kit.tsx"), "");
  writeFileSync(join(repo, "src/functions/site.ts"), "");
  const moved = new Map([
    [join(repo, "components/site/kit.tsx"), join(repo, "src/components/site/kit.tsx")],
    [join(repo, "lib/site.ts"), join(repo, "src/functions/site.ts")],
  ]);
  const newOf = (abs) =>
    moved.get(abs) ??
    (abs === join(repo, "components/site") ? join(repo, "src/components/site") : undefined) ??
    (abs === join(repo, "lib") ? join(repo, "src/functions") : undefined);
  const whole = (abs) => abs === join(repo, "components/site");
  const text =
    'const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..");\nconst read = (...p) => readFileSync(join(SITES, ...p), "utf8");\nread("lib", "site.ts");\nread("components", "site", "kit.tsx");\nread("components", "site", f);\nread("lib", f);\nx.read("lib", "site.ts");\nreadFileSync(`${SITES}/lib/site.ts`);\nreadFileSync(`${SITES}/components/site/${f}`);\n';
  const oldDir = join(repo, "scripts");
  const r = rewriteRelativeRefs(
    text,
    (t) => withoutOverlaps([...urlRefs(t), ...rootRefs(t, oldDir, newOf, whole)]),
    oldDir,
    join(repo, "scripts/__tests__"),
    newOf,
  );
  assert.match(r.text, /read\("src", "functions", "site\.ts"\)/);
  assert.match(r.text, /read\("src", "components", "site", "kit\.tsx"\)/);
  assert.match(r.text, /read\("src", "components", "site", f\)/);
  assert.match(r.text, /read\("lib", f\)/);
  assert.match(r.text, /x\.read\("lib", "site\.ts"\)/);
  assert.match(r.text, /`\$\{SITES\}\/src\/functions\/site\.ts`/);
  assert.match(r.text, /`\$\{SITES\}\/src\/components\/site\/\$\{f\}`/);
});

test("escapedSpecPairs and replaceEscapedSpecs move import specifiers pinned in a regular expression", () => {
  const pairs = escapedSpecPairs(
    [
      { from: "lib/embed.ts", to: "src/functions/embed.ts" },
      { from: "components/site/page.tsx", to: "src/components/site/page.tsx" },
    ],
    [{ prefix: "@/", root: "." }],
  );
  const text =
    'assert.match(w, /from "\\.\\/lib\\/embed\\.ts"/);\nassert.match(p, /from "@\\/components\\/site\\/page"/);\nassert.match(q, /@\\/lib\\/embed-x/);\n';
  const r = replaceEscapedSpecs(text, pairs);
  assert.match(r.text, /from "\\\.\\\/src\\\/functions\\\/embed\\\.ts"/);
  assert.match(r.text, /from "@\\\/src\\\/components\\\/site\\\/page"/);
  assert.match(r.text, /@\\\/lib\\\/embed-x/);
  assert.equal(r.count, 2);
});

test("aliasSpecPairs and replaceQuotedSpecs move whole @/ specifier strings, never a longer one", () => {
  const pairs = aliasSpecPairs(
    [{ from: "lib/marketing/content/local.ts", to: "src/constants/marketing/content/local.ts" }],
    [{ prefix: "@/", root: "." }],
  );
  const r = replaceQuotedSpecs(
    'const specs = ["@/lib/marketing/content/local", \'@/lib/marketing/content/local.ts\', "@/lib/marketing/content/local/x"];\n',
    pairs,
  );
  assert.match(r.text, /"@\/src\/constants\/marketing\/content\/local"/);
  assert.match(r.text, /'@\/src\/constants\/marketing\/content\/local\.ts'/);
  assert.match(r.text, /"@\/lib\/marketing\/content\/local\/x"/);
  assert.equal(r.count, 2);
});

test("literalRefs maps a relative folder prefix, from a moved file or to a moved folder", () => {
  const repo = join(base, `refs${(n += 1)}`);
  mkdirSync(join(repo, "scripts/__tests__"), { recursive: true });
  mkdirSync(join(repo, "src/constants/content"), { recursive: true });
  mkdirSync(join(repo, "packages/domain/src"), { recursive: true });
  const newOf = (abs) =>
    abs === join(repo, "lib/content") ? join(repo, "src/constants/content") : undefined;
  const oldDir = join(repo, "scripts");
  const newDir = join(repo, "scripts/__tests__");
  const text =
    'const C = "../lib/content";\nconst D = "../packages/domain/src";\nimport x from "../lib/content";\n';
  const r = rewriteRelativeRefs(
    text,
    (tx) => literalRefs(tx, oldDir, newDir, newOf, () => false),
    oldDir,
    newDir,
    newOf,
  );
  assert.match(r.text, /const C = "\.\.\/\.\.\/src\/constants\/content";/);
  assert.match(r.text, /const D = "\.\.\/\.\.\/packages\/domain\/src";/);
  assert.match(r.text, /import x from "\.\.\/lib\/content";/);
});

test("folderRenames and replaceFolderPaths rename a folder that moved whole, and what is below it", () => {
  const pairs = folderRenames("/r", "apps/x", ["lib/content", "lib"], (d) =>
    d === "lib/content" ? "/r/apps/x/src/constants/content" : undefined,
  );
  assert.deepEqual(pairs, [["apps/x/lib/content", "apps/x/src/constants/content"]]);
  const r = replaceFolderPaths(
    "paths: apps/x/lib/content/** and apps/x/lib/content, not apps/x/lib/content-old or apps/x/lib/contents\n",
    pairs,
  );
  assert.equal(
    r.text,
    "paths: apps/x/src/constants/content/** and apps/x/src/constants/content, not apps/x/lib/content-old or apps/x/lib/contents\n",
  );
  assert.equal(r.count, 2);
});

test('urlRefs sees the own folder written fileURLToPath(new URL(".", import.meta.url)) inside a join', () => {
  const repo = join(base, `refs${(n += 1)}`);
  mkdirSync(join(repo, "src/components/x/__tests__"), { recursive: true });
  const text = 'const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");\n';
  const r = rewriteRelativeRefs(
    text,
    urlRefs,
    join(repo, "components/x"),
    join(repo, "src/components/x/__tests__"),
    () => undefined,
  );
  assert.match(r.text, /new URL\("\.", import\.meta\.url\)\), "\.\.", "\.\.", "\.\.", "\.\."\)/);
});

test("replacePathTokens leaves a token after ./ or ../ alone in a file that moved", () => {
  const pairs = [["components/x.tsx", "src/components/x/x.tsx"]];
  const text =
    'read("../components/x.tsx"); read("components/x.tsx"); "apps/demo/components/x.tsx"';
  assert.equal(
    replacePathTokens(text, pairs, "demo", false).text,
    'read("../components/x.tsx"); read("src/components/x/x.tsx"); "apps/demo/src/components/x/x.tsx"',
  );
  assert.match(
    replacePathTokens(text, pairs, "demo").text,
    /read\("\.\.\/src\/components\/x\/x\.tsx"\)/,
  );
});

test("literalRefs reads a ../ string from the file's own folder when a root names a file there too", () => {
  const repo = join(base, `refs${(n += 1)}`);
  mkdirSync(join(repo, "scripts/__tests__"), { recursive: true });
  mkdirSync(join(repo, "src"), { recursive: true });
  writeFileSync(join(repo, "vite.config.ts"), "");
  const oldDir = join(repo, "scripts");
  const newDir = join(repo, "scripts/__tests__");
  const text =
    'const SRC = fileURLToPath(new URL("../src/", import.meta.url));\nread("../vite.config.ts");\n';
  const r = rewriteRelativeRefs(
    text,
    (tx) =>
      literalRefs(
        tx,
        oldDir,
        newDir,
        () => undefined,
        (abs) => existsSync(abs),
      ),
    oldDir,
    newDir,
    () => undefined,
  );
  assert.match(r.text, /read\("\.\.\/\.\.\/vite\.config\.ts"\)/);
});

test("replacePathTokens maps an app token written root-absolute, as Vite names a module", () => {
  const pairs = [["components/x.tsx", "src/components/x/x.tsx"]];
  assert.equal(
    replacePathTokens('load("/components/x.tsx"); "a/components/x.tsx"', pairs, "demo", false).text,
    'load("/src/components/x/x.tsx"); "a/components/x.tsx"',
  );
});

test("urlRefs maps template paths on the own folder and relative template prefixes", () => {
  const repo = join(base, `refs${(n += 1)}`);
  mkdirSync(join(repo, "src/x/__tests__"), { recursive: true });
  mkdirSync(join(repo, "packages/i18n/locales"), { recursive: true });
  writeFileSync(join(repo, "src/x/registry.ts"), "");
  const text =
    "const dir = import.meta.dirname;\nreadFileSync(`${dir}/registry.ts`);\nread(`../../packages/i18n/locales/${l}.json`);\n";
  const r = rewriteRelativeRefs(
    text,
    urlRefs,
    join(repo, "src/x"),
    join(repo, "src/x/__tests__"),
    () => undefined,
  );
  assert.match(r.text, /`\$\{dir\}\/\.\.\/registry\.ts`/);
  assert.match(r.text, /read\(`\.\.\/\.\.\/\.\.\/packages\/i18n\/locales\/\$\{l\}\.json`\)/);
});

test("cssRefs finds @import, @source and url()", () => {
  const css =
    '@import "./a.css";\n@source "../components/**/*.tsx";\n.x { background: url(./b.png); }\n';
  assert.deepEqual(
    cssRefs(css).map((r) => r.spec),
    ["./a.css", "../components/**/*.tsx", "./b.png"],
  );
});

test("replacePathTokens: whole tokens only; app-relative tokens after ./, ../ or the app folder", () => {
  const pairs = [["src/lib/a.ts", "src/functions/a.ts"]];
  const text =
    'a "src/lib/a.ts" b "../src/lib/a.ts" c "apps/x/src/lib/a.ts" d "other/src/lib/a.ts" e "src/lib/a.tsx"';
  const r = replacePathTokens(text, pairs, "x");
  assert.equal(
    r.text,
    'a "src/functions/a.ts" b "../src/functions/a.ts" c "apps/x/src/functions/a.ts" d "other/src/lib/a.ts" e "src/lib/a.tsx"',
  );
  assert.equal(r.count, 3);
});

function repoWith(files) {
  const repo = join(base, `repo${(n += 1)}`);
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, p)), { recursive: true });
    writeFileSync(join(repo, p), t);
  }
  const git = (...a) => execFileSync("git", a, { cwd: repo, stdio: "pipe" });
  git("init", "-q");
  git("add", "-A");
  return repo;
}

test("buildAppsPlan and applyApp: moves, rewrites, fixups once, and a second run changes nothing", () => {
  const repo = repoWith({
    "apps/demo/package.json": '{ "scripts": { "test": "node --test src/lib/*.test.ts" } }\n',
    "apps/demo/src/main.tsx":
      'import { Panel } from "./components/panel";\nimport "./styles.css";\nexport const m = Panel;\n',
    "apps/demo/src/styles.css": '@import "./components/panel.css";\n@source "./components";\n',
    "apps/demo/src/components/panel.tsx":
      'import { price } from "../lib/price";\nimport { now } from "@/lib/use-now";\nexport function Panel() { return price + now; }\n',
    "apps/demo/src/components/panel.css": ".p {}\n",
    "apps/demo/src/lib/price.ts": "export const price = 1;\n",
    "apps/demo/src/lib/use-now.ts": "export const now = 2;\n",
    "apps/demo/src/lib/price.test.ts":
      'import { price } from "./price";\nconst src = readFileSync(new URL("./price.ts", import.meta.url), "utf8");\nexport const t = [price, src];\n',
    "apps/demo/scripts/list.mjs": 'export const files = ["src/lib/price.ts"];\n',
    "apps/academorix/docs/src/internal/standards/demo.md": "See apps/demo/src/lib/price.ts.\n",
    "apps/other/scripts/read.mjs": 'export const p = "../demo/src/lib/price.ts";\n',
    "apps/demo/src/legacy/old.ts": "export const old = 3;\n",
    "apps/demo/scripts/walk.mjs":
      'const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");\nexport const d = readdirSync(join(app, "src", "legacy"));\n',
  });
  const config = {
    rules: [
      { from: "src/", kind: "loose" },
      { from: "src/lib/", kind: "lib" },
      { from: "src/components/", kind: "components" },
      { from: "src/legacy/", kind: "constants", name: "legacy" },
    ],
    entries: ["src/main.tsx"],
    aliases: [{ prefix: "@/", root: "src" }],
    refine: { kebab: false, suffix: false }, // the refine stage has its own test (apps-refine.test.mjs)
    fixups: [
      {
        file: "apps/demo/package.json",
        from: "src/lib/*.test.ts",
        to: "src/functions/__tests__/*.test.ts",
      },
    ],
  };
  const layout = { apps: { demo: config } };
  const plan = buildAppsPlan(repo, layout);
  assert.equal(plan.summary.demo, 7);
  const report = applyApp({
    repoRoot: repo,
    name: "demo",
    config,
    moves: plan.apps.demo.moves,
    format: false,
  });
  const read = (p) => readFileSync(join(repo, p), "utf8");
  assert.equal(report.moved, 7);
  assert.deepEqual(report.broken, []);
  assert.ok(existsSync(join(repo, "apps/demo/src/components/panel/panel.tsx")));
  assert.match(read("apps/demo/src/main.tsx"), /"\.\/components\/panel\/panel"/);
  assert.match(read("apps/demo/src/main.tsx"), /"\.\/styles\/styles\.css"/);
  assert.match(read("apps/demo/src/components/panel/panel.tsx"), /"\.\.\/\.\.\/functions\/price"/);
  assert.match(read("apps/demo/src/components/panel/panel.tsx"), /"@\/hooks\/use-now"/);
  assert.match(
    read("apps/demo/src/styles/styles.css"),
    /@import "\.\.\/components\/panel\/panel\.css"/,
  );
  assert.match(read("apps/demo/src/styles/styles.css"), /@source "\.\.\/components"/);
  const t = read("apps/demo/src/functions/__tests__/price.test.ts");
  assert.match(t, /from "\.\.\/price"/);
  assert.match(t, /new URL\("\.\.\/price\.ts", import\.meta\.url\)/);
  assert.match(read("apps/demo/scripts/list.mjs"), /"src\/functions\/price\.ts"/);
  assert.match(
    read("apps/academorix/docs/src/internal/standards/demo.md"),
    /apps\/demo\/src\/functions\/price\.ts/,
  );
  assert.match(read("apps/other/scripts/read.mjs"), /"\.\.\/demo\/src\/functions\/price\.ts"/);
  assert.match(read("apps/demo/package.json"), /src\/functions\/__tests__\/\*\.test\.ts/);
  assert.equal(existsSync(join(repo, "apps/demo/src/lib")), false, "the emptied folder is removed");
  // a folder gone in this same run is mapped to its new place
  assert.match(read("apps/demo/scripts/walk.mjs"), /join\(app, "src", "constants", "legacy"\)/);
  assert.ok(report.staleDirs.length === 0, report.staleDirs.join("; "));
  assert.equal(report.fixups, 1);
  // idempotent
  assert.deepEqual(pendingMoves(repo, "demo", plan.apps.demo.moves), []);
  assert.deepEqual(pendingFixups(repo, config.fixups), []);
  const again = applyApp({
    repoRoot: repo,
    name: "demo",
    config,
    moves: plan.apps.demo.moves,
    format: false,
  });
  assert.equal(again.moved, 0);
  assert.equal(again.fixups, 0);
  assert.deepEqual(again.unmatchedFixups, []);
  // a plan built on the moved tree, with the committed plan, is the same plan
  assert.deepEqual(buildAppsPlan(repo, layout, plan), plan);
});

test("buildAppsPlan from a base commit re-plans one app base to final when a layout change sends an applied file on", () => {
  const files = {
    "apps/demo/scripts/lib/run.mjs": "export const run = 1;\n",
    "apps/demo/scripts/lib/run.test.mjs":
      'import { run } from "./run.mjs";\nexport const t = run;\n',
    "apps/demo/scripts/main.mjs": 'import { run } from "./lib/run.mjs";\nexport const m = run;\n',
  };
  const first = { rules: [], testsInto: ["scripts/"] };
  const second = {
    rules: [{ from: "scripts/lib/", kind: "assets", to: "scripts/functions" }],
    testsInto: ["scripts/"],
  };
  const repo = repoWith(files);
  const git = (...a) => execFileSync("git", a, { cwd: repo, encoding: "utf8" });
  git("config", "user.name", "plan test");
  git("config", "user.email", "plan@example.invalid");
  git("commit", "-q", "-m", "base");
  const baseSha = git("rev-parse", "HEAD").trim();
  const plan1 = buildAppsPlan(repo, { apps: { demo: first } });
  applyApp({
    repoRoot: repo,
    name: "demo",
    config: first,
    moves: plan1.apps.demo.moves,
    format: false,
  });
  git("add", "-A");
  git("commit", "-q", "-m", "tip");
  assert.ok(existsSync(join(repo, "apps/demo/scripts/lib/__tests__/run.test.mjs")));
  // planned from the tree, the recorded move of the test stays where the old layout put it: it is left in lib/
  const stacked = buildAppsPlan(repo, { apps: { demo: second } }, plan1);
  assert.deepEqual(
    stacked.apps.demo.moves.map((m) => m.to),
    ["scripts/lib/__tests__/run.test.mjs", "scripts/functions/run.mjs"].sort(),
  );
  // a plan re-run after the base plan, before the apply, adds no second move for a place that is already an end
  const first2 = buildAppsPlan(repo, { apps: { demo: second } }, plan1, {
    from: baseSha,
    only: "demo",
  });
  assert.deepEqual(buildAppsPlan(repo, { apps: { demo: second } }, first2), first2);
  // planned from the base, the recorded plan of that app is replaced by one move per file, base to final
  const plan2 = buildAppsPlan(repo, { apps: { demo: second } }, plan1, {
    from: baseSha,
    only: "demo",
  });
  assert.deepEqual(
    plan2.apps.demo.moves.map((m) => [m.from, m.to]),
    [
      ["scripts/lib/run.mjs", "scripts/functions/run.mjs"],
      ["scripts/lib/run.test.mjs", "scripts/functions/__tests__/run.test.mjs"],
    ],
  );
  // an app that is not named keeps its recorded moves
  const other = buildAppsPlan(repo, { apps: { demo: first } }, plan1, { from: baseSha, only: "x" });
  assert.deepEqual(other.apps.demo.moves, plan1.apps.demo.moves);
  // the replay: the base with that plan reaches the final place in one pass
  git("checkout", "-q", baseSha);
  const report = applyApp({
    repoRoot: repo,
    name: "demo",
    config: second,
    moves: plan2.apps.demo.moves,
    format: false,
  });
  assert.equal(report.moved, 2);
  assert.deepEqual(report.broken, []);
  assert.equal(existsSync(join(repo, "apps/demo/scripts/lib")), false);
  assert.match(
    readFileSync(join(repo, "apps/demo/scripts/main.mjs"), "utf8"),
    /"\.\/functions\/run\.mjs"/,
  );
  assert.match(
    readFileSync(join(repo, "apps/demo/scripts/functions/__tests__/run.test.mjs"), "utf8"),
    /from "\.\.\/run\.mjs"/,
  );
});

test("a fixup whose replacement contains its own text is refused", () => {
  const repo = repoWith({ "apps/demo/package.json": "{}\n" });
  assert.throws(
    () =>
      applyApp({
        repoRoot: repo,
        name: "demo",
        config: { fixups: [{ file: "apps/demo/package.json", from: "src", to: "src/x" }] },
        moves: [],
        format: false,
      }),
    /would apply twice/,
  );
});

test("a regeneration step rebuilds a generated file with its own tool on a copy, and a second run changes nothing", () => {
  const repo = repoWith({
    "tools/count.mjs":
      'import { readdirSync, writeFileSync } from "node:fs";\nwriteFileSync(process.env.COUNT_FILE, `${readdirSync("src").length}\\n`);\n',
    "src/a.ts": "export const a = 1;\n",
    "baseline.txt": "0\n",
  });
  const step = { file: "baseline.txt", env: "COUNT_FILE", argv: ["tools/count.mjs"] };
  // a dry run reports the difference and writes nothing
  assert.deepEqual(pendingRegenerations(repo, [step]), [step]);
  assert.equal(readFileSync(join(repo, "baseline.txt"), "utf8"), "0\n");
  assert.equal(runRegeneration(repo, step, true), true);
  assert.equal(readFileSync(join(repo, "baseline.txt"), "utf8"), "1\n");
  assert.equal(runRegeneration(repo, step, true), false);
  assert.deepEqual(pendingRegenerations(repo, [step]), []);
  assert.deepEqual(pendingRegenerations(repo, undefined), []);
});

test("applyApp rebuilds the generated files the app's layout names, after the fixups, and counts them", () => {
  const repo = repoWith({
    "apps/demo/src/lib/price.ts": "export const price = 1;\n",
    "tools/count.mjs":
      'import { readFileSync, writeFileSync } from "node:fs";\nconst n = readFileSync("apps/demo/src/functions/price.ts", "utf8").length;\nwriteFileSync(process.env.COUNT_FILE, `${n}\\n`);\n',
    "baseline.txt": "0\n",
  });
  const config = {
    rules: [{ from: "src/lib/", kind: "lib" }],
    regenerate: [{ file: "baseline.txt", env: "COUNT_FILE", argv: ["tools/count.mjs"] }],
  };
  const plan = buildAppsPlan(repo, { apps: { demo: config } });
  const first = applyApp({
    repoRoot: repo,
    name: "demo",
    config,
    moves: plan.apps.demo.moves,
    format: false,
  });
  assert.equal(first.regenerated, 1);
  assert.equal(readFileSync(join(repo, "baseline.txt"), "utf8"), "24\n");
  const again = applyApp({
    repoRoot: repo,
    name: "demo",
    config,
    moves: plan.apps.demo.moves,
    format: false,
  });
  assert.equal(again.regenerated, 0);
});

test("the committed apps layout: no fixup applies twice, every fixup and regeneration step is complete", () => {
  const layout = readLayout();
  for (const [name, app] of Object.entries(layout.apps)) {
    for (const fx of app.fixups ?? []) {
      assert.ok(fx.file && typeof fx.from === "string" && typeof fx.to === "string", name);
      assert.ok(fx.from.length > 0, `${name}: ${fx.file} has an empty "from"`);
      assert.equal(fx.to.includes(fx.from), false, `${name}: ${fx.file}: "to" contains "from"`);
    }
    for (const step of app.regenerate ?? []) {
      assert.ok(step.file && step.env && Array.isArray(step.argv) && step.argv.length > 0, name);
      assert.ok(
        step.argv.every((a) => typeof a === "string"),
        name,
      );
    }
  }
  // the pressables baseline is rebuilt for the landing, whose lib/analytics.tsx now sits under a scanned folder
  assert.equal(layout.apps.landing.regenerate?.[0]?.file, ".generated/pressables-baseline.json");
});
