/*
 * The site's kit parts kept in @academorix/theming (ACA-989 the small, flat and disabled buttons;
 * ACA-991 the compound text field): styles/v3 imports each library sheet once, where it stands in
 * the cascade; build-css.mjs puts its rules there (so public/v3/site.css is the build of the sources,
 * site-v2.test.mjs); the site no longer writes those parts itself; an import the library does not
 * export fails the build instead of dropping rules.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { build, inlineLibrary, librarySheet } from "../build-css.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const LIBRARY = join(
  SITES,
  "..",
  "..",
  "..",
  "packages",
  "figentra",
  "theming",
  "assets",
  "css",
  "site",
);
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const sources = readdirSync(join(SITES, "src", "styles", "v3"))
  .filter((f) => f.endsWith(".css"))
  .sort()
  .map((f) => ({ f, css: read("src", "styles", "v3", f) }));
const IMPORT = /@import\s+"@academorix\/theming\/site\/([^"]+)"\s*;/g;
const imports = sources.flatMap(({ f, css }) =>
  [...css.matchAll(IMPORT)].map((m) => ({ f, sheet: m[1] })),
);
const uncomment = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

test("styles/v3 imports every library sheet of the site's kit exactly once", () => {
  const library = readdirSync(LIBRARY)
    .filter((f) => f.endsWith(".css"))
    .sort();
  assert.ok(library.length > 0);
  assert.deepEqual(imports.map((i) => i.sheet).sort(), library);
});

test("the moved parts are written in the library only", () => {
  const own = sources.map(({ css }) => uncomment(css)).join("\n");
  for (const part of [
    /(^|\n)\.ax \.st-btn-sm \{/,
    /(^|\n)\.ax \.st-btn-ghost \{/,
    /(^|\n)\.ax \.st-btn-quiet \{/,
    /(^|\n)\.ax \.st-btn\[disabled\],/,
    /(^|\n)\.ax \.field \{/,
    /(^|\n)\.ax \.input \{/,
    /(^|\n)\.ax \.input:focus-within \{/,
    /(^|\n)\.ax \.st-err \{/,
    /(^|\n)\.ax \.input\[aria-invalid="true"\],/,
  ])
    assert.doesNotMatch(own, part, `${part} is the library's (css/site)`);
});

test("an import is resolved through the library's exports and put in its place", () => {
  assert.match(
    librarySheet("site/button-flat.css"),
    /packages\/figentra\/theming\/assets\/css\/site\/button-flat\.css$/,
  );
  assert.throws(() => librarySheet("site/../src/index.ts"), /does not export the stylesheet/);
  const css = inlineLibrary(
    '.ax .a{color:red}\n@import "@academorix/theming/site/button-small.css";\n.ax .b{color:blue}',
  );
  const at = (s) => css.indexOf(s);
  assert.ok(at(".ax .a") < at(".ax .st-btn-sm") && at(".ax .st-btn-sm") < at(".ax .b"));
});

test("the built sheet carries the library's rules", () => {
  const built = build(sources.map(({ css }) => css));
  assert.match(built, /\.ax \.st-btn-ghost\{/);
  assert.match(built, /\.ax \.st-btn-quiet\{/);
  assert.match(built, /\.ax \.st-btn-sm\{/);
  assert.match(built, /\.ax \.st-btn\[disabled\]/);
  assert.match(built, /\.ax \.field\{/);
  assert.match(built, /\.ax \.input\{/);
  assert.match(built, /\.ax \.st-err\{/);
  assert.match(built, /\.ax \.input\[aria-invalid="true"\],/);
  assert.doesNotMatch(built, /@import/);
});
