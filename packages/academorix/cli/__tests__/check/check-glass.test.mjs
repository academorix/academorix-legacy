#!/usr/bin/env node
/* Tests for check-glass.mjs using node:test: the scanner on fixtures, a temp tree that must fail, and the real tree. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { leftToGenerator, scan } from "../../src/core/scripts/check/check-glass.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "../../src/core/scripts/check/check-glass.script.mjs");

const found = (path, text) => scan(path, text).map((f) => f.found);

test("a Tailwind backdrop blur in a screen fails", () => {
  const tsx = `export const Bar = () => <div className="sticky top-0 bg-background/90 backdrop-blur" />;`;
  assert.deepEqual(found("apps/academorix/console/src/bar.tsx", tsx), ["backdrop-blur"]);
  assert.deepEqual(
    found("apps/academorix/console/src/a.tsx", `const A = "bg-surface/70 backdrop-blur-xl";`),
    ["backdrop-blur-xl"],
  );
  assert.deepEqual(
    found("apps/academorix/console/src/b.tsx", `const B = "md:backdrop-saturate-150";`),
    ["backdrop-saturate-150"],
  );
  assert.deepEqual(
    found("apps/academorix/console/src/c.tsx", `const C = "backdrop-blur-[12px]";`),
    ["backdrop-blur-[12px]"],
  );
});

test("a backdrop-filter in a stylesheet, a string or an inline style fails", () => {
  assert.deepEqual(
    found(
      "apps/academorix/landing/src/styles/land/x.css",
      `.card {\n  backdrop-filter: blur(12px);\n}`,
    ),
    ["backdrop-filter: blur(12px)"],
  );
  assert.deepEqual(
    found(
      "apps/academorix/landing/src/styles/land/x.css",
      `.card { -webkit-backdrop-filter: blur(20px) saturate(1.2); }`,
    ),
    ["-webkit-backdrop-filter: blur(20px) saturate(1.2)"],
  );
  assert.deepEqual(
    found(
      "apps/sites/sites/src/assets/embed/x.js",
      `const css = "div{backdrop-filter:blur(3px)}";`,
    ),
    ["backdrop-filter:blur(3px)"],
  );
  assert.deepEqual(
    found("apps/academorix/console/src/x.tsx", `<div style={{ backdropFilter: "blur(8px)" }} />`),
    [`backdropFilter: "blur(8px)"`],
  );
});

test("the line of each finding is given", () => {
  const f = scan(
    "apps/academorix/landing/src/styles/x.css",
    `.a {\n  color: red;\n}\n.b {\n  backdrop-filter: blur(9px);\n}`,
  );
  assert.equal(f[0]?.line, 5);
});

test("the glass utility, the scrim, a phone frame's iOS chrome and fallbacks pass", () => {
  assert.deepEqual(
    found("apps/academorix/console/src/a.tsx", `const A = "glass is-floating border";`),
    [],
  );
  const scrim = `"bg-background/55 backdrop-blur-[6px] [@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none"`;
  assert.deepEqual(found("apps/academorix/console/src/scrim.tsx", `const SCRIM = ${scrim};`), []);
  assert.deepEqual(
    found(
      "apps/academorix/landing/src/styles/land.css",
      `.ld-scrim { backdrop-filter: blur(6px); }`,
    ),
    [],
  );
  assert.deepEqual(
    found(
      "apps/oversight/oversight/src/styles/styles.css",
      `.s::before { backdrop-filter: var(--overlay-scrim-blur); }`,
    ),
    [],
  );
  assert.deepEqual(
    found(
      "apps/sites/sites/src/styles/v3/app/80-app.css",
      `.fr-glass-tabbar { backdrop-filter: blur(14px) saturate(1.8); }`,
    ),
    [],
  );
  assert.deepEqual(
    found(
      "apps/academorix/landing/src/styles/land.css",
      `@media (x) { .h { backdrop-filter: none; } }`,
    ),
    [],
  );
  assert.deepEqual(
    found("apps/academorix/landing/src/styles/land.css", `.ld-sticky { @apply glass; }`),
    [],
  );
});

test("the files whose role is the glass itself pass; the same text elsewhere fails", () => {
  const recipe = `.bar { backdrop-filter: blur(var(--ld-glass-blur)) saturate(var(--ld-glass-saturate)); }`;
  assert.deepEqual(found("apps/academorix/landing/src/styles/land/glass.css", recipe), []);
  assert.equal(found("apps/academorix/landing/src/styles/land/other.css", recipe).length, 1);
  const utility = `@utility glass { backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate)); }`;
  assert.deepEqual(found("packages/figentra/theming/assets/css/roles.css", utility), []);
  assert.equal(found("apps/academorix/console/src/styles/styles.css", utility).length, 1);
});

test("comments and look-alike names are not findings", () => {
  const tsx = [
    "/* solid under no backdrop-filter: blur(12px) support */",
    "// a backdrop-blur would double-blur here",
    `const a = <Modal.Backdrop className="sheet-backdrop" />;`,
    `const url = "https://example.test/backdrop-blur";`,
  ].join("\n");
  assert.deepEqual(found("apps/academorix/console/src/x.tsx", tsx), []);
});

test("a backdrop class in a stylesheet's @apply fails, with any variant", () => {
  assert.deepEqual(
    found(
      "apps/academorix/landing/src/styles/x.css",
      `.bar {\n  @apply bg-surface/70 backdrop-blur-xl;\n}`,
    ),
    ["backdrop-blur-xl"],
  );
  assert.deepEqual(
    found(
      "apps/sites/sites/src/styles/v3/x.css",
      `.a { @apply md:backdrop-blur hover:backdrop-saturate-150 !backdrop-blur-sm; }`,
    ),
    ["backdrop-blur", "backdrop-saturate-150", "backdrop-blur-sm"],
  );
  assert.equal(
    scan(
      "apps/academorix/landing/src/styles/x.css",
      `.a {\n  color: red;\n  @apply backdrop-blur;\n}`,
    )[0]?.line,
    3,
  );
  assert.deepEqual(
    found(
      "apps/academorix/landing/src/styles/x.css",
      `.a { @apply glass is-floating; }\n.s { @apply backdrop-blur-[6px] motion-reduce:backdrop-blur-none; }`,
    ),
    [],
  );
  assert.deepEqual(
    found("apps/academorix/landing/src/styles/x.css", `.my-backdrop-blur-card { color: red; }`),
    [],
  );
});

test("an inline backdropFilter given anything but a written allowed value fails", () => {
  assert.deepEqual(
    found("apps/academorix/console/src/x.tsx", `<div style={{ backdropFilter: blur }} />`),
    ["backdropFilter"],
  );
  assert.deepEqual(found("apps/academorix/console/src/x.tsx", `const s = { backdropFilter };`), [
    "backdropFilter",
  ]);
  assert.deepEqual(
    found("apps/academorix/console/src/x.ts", `el.style.WebkitBackdropFilter = value;`),
    ["WebkitBackdropFilter"],
  );
  assert.deepEqual(
    found("apps/academorix/console/src/x.ts", `el.style.setProperty("backdrop-filter", v);`),
    [`setProperty("backdrop-filter"`],
  );
  assert.deepEqual(
    found("apps/academorix/console/src/x.tsx", `<div style={{ backdropFilter: "blur(6px)" }} />`),
    [],
  );
});

test("a feature query is not a finding; a blur behind one is", () => {
  assert.deepEqual(
    found(
      "apps/academorix/console/src/x.tsx",
      `const A = "bg-background supports-[backdrop-filter]:bg-background/60";`,
    ),
    [],
  );
  assert.deepEqual(
    found(
      "apps/academorix/console/src/x.tsx",
      `const A = "not-supports-[backdrop-filter:blur(1px)]:bg-background";`,
    ),
    [],
  );
  assert.deepEqual(
    found(
      "apps/academorix/landing/src/styles/x.css",
      `@supports not (backdrop-filter: blur(1px)) {\n  .a { background: var(--surface); }\n}`,
    ),
    [],
  );
  assert.deepEqual(
    found(
      "apps/academorix/console/src/x.tsx",
      `const A = "supports-[backdrop-filter]:backdrop-blur-md";`,
    ),
    ["backdrop-blur-md"],
  );
  assert.deepEqual(
    found(
      "apps/academorix/landing/src/styles/x.css",
      `@supports (backdrop-filter: blur(1px)) {\n  .a { backdrop-filter: blur(12px); }\n}`,
    ),
    ["backdrop-filter: blur(12px)"],
  );
});

test("must fail: a tree with a blurred card exits 1 and names the file", () => {
  const dir = mkdtempSync(join(tmpdir(), "glass-"));
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(
    join(dir, "src", "card.tsx"),
    `export const C = () => <div className="bg-surface/70 backdrop-blur" />;\n`,
  );
  writeFileSync(
    join(dir, "src", "ok.tsx"),
    `export const B = () => <div className="glass border-b" />;\n`,
  );
  const r = spawnSync(process.execPath, [script, dir], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /card\.tsx:1 writes a backdrop filter \(backdrop-blur\)/);
  assert.doesNotMatch(r.stderr, /ok\.tsx/);
});

test("must fail: an @apply backdrop blur in a stylesheet exits 1", () => {
  const dir = mkdtempSync(join(tmpdir(), "glass-"));
  writeFileSync(join(dir, "bar.css"), `.bar {\n  @apply sticky lg:backdrop-blur-lg;\n}\n`);
  const r = spawnSync(process.execPath, [script, dir], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /bar\.css:2 writes a backdrop filter \(backdrop-blur-lg\)/);
});

test("must fail: a served stylesheet under public is read unless it is its generator's declared output", () => {
  const dir = mkdtempSync(join(tmpdir(), "glass-"));
  mkdirSync(join(dir, "public", "v1"), { recursive: true });
  const blur = `.hd{backdrop-filter:blur(10px)}\n`;
  const header = (generator) => `/* Generated by ${generator} from styles/*.css: edit those. */\n`;
  writeFileSync(join(dir, "public", "v1", "site.css"), blur);
  // Naming the real checked generator skips nothing: this path is not one of the outputs it declares.
  writeFileSync(
    join(dir, "public", "v1", "built.css"),
    header("apps/sites/sites/scripts/build-css.mjs") + blur,
  );
  // A header naming a generator that is not in the repo, or one with no --check, skips nothing.
  writeFileSync(
    join(dir, "public", "v1", "missing.css"),
    header("apps/x/scripts/build-css.mjs") + blur,
  );
  writeFileSync(
    join(dir, "public", "v1", "unchecked.css"),
    header("packages/academorix/cli/src/core/scripts/check/check-links.script.mjs") + blur,
  );
  const r = spawnSync(process.execPath, [script, dir], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /public\/v1\/site\.css:1 writes a backdrop filter/);
  assert.match(r.stderr, /public\/v1\/missing\.css:2 writes a backdrop filter/);
  assert.match(r.stderr, /public\/v1\/unchecked\.css:2 writes a backdrop filter/);
  assert.match(r.stderr, /public\/v1\/built\.css:2 writes a backdrop filter/);
});

test("must fail: a faked header under any public folder in the repo is read, naming the real generator", async () => {
  const repo = join(here, "..", "..", "..", "..", "..");
  const blur = `.hd{backdrop-filter:blur(10px)}\n`;
  const header = `/* Generated by apps/sites/sites/scripts/build-css.mjs from apps/sites/sites/src/styles/v3/*.css: edit those, then run it. */\n`;
  for (const path of [
    "apps/academorix/console/public/zz/sneak.css",
    // Next to the real output, in the same folder, is still not a declared output.
    "apps/sites/sites/public/v3/sneak.css",
    "apps/sites/sites/public/v3/site.js",
  ]) {
    assert.equal(await leftToGenerator(join(repo, path), header + blur), false, path);
    assert.deepEqual(
      scan(path, header + blur).map((f) => `${f.path}:${f.line} ${f.found}`),
      [`${path}:2 backdrop-filter:blur(10px)`],
    );
  }
});

test("must fail: a generator that declares no outputs skips nothing, even with a --check run", () => {
  const dir = mkdtempSync(join(tmpdir(), "glass-"));
  mkdirSync(join(dir, "public"), { recursive: true });
  // A real repo generator with a --check run that exports no SHEETS: nothing it names is skipped.
  writeFileSync(
    join(dir, "public", "x.css"),
    `/* Generated by apps/sites/sites/scripts/build-embed.mjs from x */\n.hd{backdrop-filter:blur(10px)}\n`,
  );
  const r = spawnSync(process.execPath, [script, dir], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /public\/x\.css:2 writes a backdrop filter/);
});

test("must fail: a hand-written Generated header on a source file skips nothing", () => {
  const dir = mkdtempSync(join(tmpdir(), "glass-"));
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(
    join(dir, "src", "sneak.tsx"),
    `// Generated by me.mjs from nothing\nexport const S = () => <div className="backdrop-blur-xl" />;\n`,
  );
  // Even naming the real checked generator: a source file is not a served file under public.
  writeFileSync(
    join(dir, "src", "named.tsx"),
    `/* Generated by apps/sites/sites/scripts/build-css.mjs from apps/sites/sites/src/styles/v3/*.css */\nexport const N = "backdrop-blur-lg";\n`,
  );
  mkdirSync(join(dir, "public"), { recursive: true });
  writeFileSync(
    join(dir, "public", "page.tsx"),
    `// Generated by apps/sites/sites/scripts/build-css.mjs from x\nexport const P = "backdrop-blur-md";\n`,
  );
  const r = spawnSync(process.execPath, [script, dir], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /sneak\.tsx:2 writes a backdrop filter \(backdrop-blur-xl\)/);
  assert.match(r.stderr, /named\.tsx:2 writes a backdrop filter \(backdrop-blur-lg\)/);
  assert.match(r.stderr, /page\.tsx:2 writes a backdrop filter \(backdrop-blur-md\)/);
});

test("the CLI reads a file path, and skips a dangling link", () => {
  const dir = mkdtempSync(join(tmpdir(), "glass-"));
  const bad = join(dir, "card.tsx");
  writeFileSync(bad, `export const C = () => <div className="backdrop-blur" />;\n`);
  const one = spawnSync(process.execPath, [script, bad], { encoding: "utf8" });
  assert.equal(one.status, 1, one.stdout + one.stderr);
  assert.match(one.stderr, /card\.tsx:1 writes a backdrop filter/);

  const tree = mkdtempSync(join(tmpdir(), "glass-"));
  writeFileSync(join(tree, "ok.tsx"), `export const B = () => <div className="glass" />;\n`);
  symlinkSync(join(tree, "gone.tsx"), join(tree, "dangling.tsx"));
  const walked = spawnSync(process.execPath, [script, tree], { encoding: "utf8" });
  assert.equal(walked.status, 0, walked.stdout + walked.stderr);
  assert.match(walked.stdout, /check-glass: ok \(1 files\)/);
  const direct = spawnSync(process.execPath, [script, join(tree, "dangling.tsx")], {
    encoding: "utf8",
  });
  assert.equal(direct.status, 0, direct.stdout + direct.stderr);
  assert.match(direct.stderr, /skipped .*dangling\.tsx/);
});

test("in the repo only the academy sites' served sheet is left to its generator", async () => {
  const repo = join(here, "..", "..", "..", "..", "..");
  const site = join(repo, "apps/sites/sites/public/v3/site.css");
  assert.equal(await leftToGenerator(site, readFileSync(site, "utf8")), true);
  const art = join(
    repo,
    "apps/oversight/oversight/oversight-mobile/src/functions/people-art.function.ts",
  );
  const artText = readFileSync(art, "utf8");
  assert.equal(await leftToGenerator(art, artText), false);
  assert.deepEqual(
    scan("apps/oversight/oversight/oversight-mobile/src/functions/people-art.function.ts", artText),
    [],
  );
});

test("the real tree passes", () => {
  const r = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
