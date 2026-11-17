/**
 * Guardrail for `components/land/shell/font-preload.tsx`: the first-screen font preloads must name
 * files that exist, must be the very files the `@font-face` rules in `styles/fonts.css` (the
 * @fontsource CSS it imports) serve for that family and weight, must only run for Latin-script
 * locales (the Arabic locale has its own three faces), must be valid font hints, and must stay inside
 * a byte budget. The component is TSX with asset imports, so it cannot be imported in node: this
 * test reads its source text (regex on the imports, the `NON_LATIN` list, the two file arrays and the
 * `preload(...)` call). Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(WEB, p), "utf8");

const source = read("components/land/shell/font-preload.tsx");
const fontsCss = read("styles/fonts.css");
const localeSource = read("lib/i18n/locale.ts");

/** The most preload links one page may emit (the Latin path today: 2 Condensed + 4 Barlow + 2 Geist + 1 Mono). */
const MAX_PRELOADS = 9;

const FAMILY_OF_PACKAGE = {
  barlow: "Barlow",
  "barlow-condensed": "Barlow Condensed",
  geist: "Geist",
  "geist-mono": "Geist Mono",
  tajawal: "Tajawal",
  changa: "Changa",
};

/** `import name from "@fontsource/pkg/files/x.woff2"` -> { name: { spec, pkg, file } }. */
const imports = new Map();
for (const [, name, spec] of source.matchAll(
  /^import\s+(\w+)\s+from\s+"(@fontsource\/[^"]+\.woff2)";/gm,
)) {
  const m = /^@fontsource\/([^/]+)\/files\/([^/]+)\.woff2$/.exec(spec);
  assert.ok(m, `${spec} is not an @fontsource files/ path`);
  imports.set(name, { spec, pkg: m[1], file: m[2], path: join(WEB, "node_modules", spec) });
}

/** The two arrays in `locale === "ar" ? [...] : [...]`. */
const branch = /locale\s*===\s*"ar"\s*\?\s*\[([^\]]*)\]\s*:\s*\[([^\]]*)\]/.exec(source);
const names = (s) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
const arabicFiles = branch ? names(branch[1]) : [];
const latinFiles = branch ? names(branch[2]) : [];

/** Every woff2 an @font-face rule in the @fontsource CSS imported by fonts.css points at. */
const faces = new Map();
for (const [, spec] of fontsCss.matchAll(/@import "(@fontsource\/[^"]+\.css)";/g)) {
  const cssPath = join(WEB, "node_modules", spec);
  if (!existsSync(cssPath)) continue;
  const css = readFileSync(cssPath, "utf8");
  for (const [, body] of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const family = /font-family:\s*['"]([^'"]+)['"]/.exec(body)?.[1];
    const weight = /font-weight:\s*(\d+)/.exec(body)?.[1];
    const style = /font-style:\s*(\w+)/.exec(body)?.[1];
    const url = /url\(([^)]+\.woff2)\)\s*format\('woff2'\)/.exec(body)?.[1];
    if (!family || !weight || !style || !url) continue;
    const file = join(dirname(cssPath), url.replace(/['"]/g, ""));
    if (existsSync(file)) faces.set(realpathSync(file), { family, weight, style, spec });
  }
}

test("the component source has the shape this test reads", () => {
  assert.ok(branch, 'expected `locale === "ar" ? [...] : [...]` in font-preload.tsx');
  assert.ok(imports.size > 0, "no @fontsource woff2 imports found");
  assert.ok(arabicFiles.length > 0 && latinFiles.length > 0);
  for (const n of [...arabicFiles, ...latinFiles]) {
    assert.ok(imports.has(n), `${n} is preloaded but not imported from @fontsource`);
  }
  for (const n of imports.keys()) {
    assert.ok([...arabicFiles, ...latinFiles].includes(n), `${n} is imported but never preloaded`);
  }
});

test("every preloaded font file exists where the bundler reads it", () => {
  for (const [name, f] of imports) {
    assert.ok(existsSync(f.path), `${name}: ${f.spec} is missing on disk`);
    assert.ok(readFileSync(f.path).length > 1000, `${name}: ${f.spec} is empty`);
  }
});

test("each preloaded file is the file a fonts.css @font-face rule serves for that family, weight and style", () => {
  assert.ok(
    faces.size > 0,
    "no @font-face rules found in the @fontsource CSS imported by fonts.css",
  );
  for (const [name, f] of imports) {
    const face = faces.get(realpathSync(f.path));
    assert.ok(face, `${name}: no @font-face rule in styles/fonts.css points at ${f.spec}`);
    // File names read `<family>-<subset>-<weight>-<style>`: the same weight and style the rule declares.
    const m = /^(.+)-(latin|arabic)-(\d+)-(normal|italic)$/.exec(f.file);
    assert.ok(m, `${f.file} does not follow the fontsource naming`);
    assert.equal(face.weight, m[3], `${name}: weight differs from its @font-face rule`);
    assert.equal(face.style, m[4], `${name}: style differs from its @font-face rule`);
    assert.equal(
      face.family,
      FAMILY_OF_PACKAGE[f.pkg],
      `${name}: family differs from its @font-face rule`,
    );
  }
});

test("Latin faces are preloaded on the Latin path only, Arabic faces on the Arabic path only", () => {
  for (const n of latinFiles)
    assert.match(imports.get(n).file, /-latin-/, `${n} is not a Latin subset`);
  for (const n of arabicFiles)
    assert.match(imports.get(n).file, /-arabic-/, `${n} is not an Arabic subset`);
  // The three Geist faces the hero frame captions are drawn in.
  for (const f of [
    "geist-latin-500-normal",
    "geist-latin-700-normal",
    "geist-mono-latin-400-normal",
  ]) {
    assert.ok(
      latinFiles.some((n) => imports.get(n).file === f),
      `${f} is not preloaded on the Latin path`,
    );
  }
});

test("the preload runs for Latin-script locales only, and never for the other scripts", () => {
  const nonLatinList = /const NON_LATIN[^=]*=\s*\[([^\]]*)\]/.exec(source);
  assert.ok(nonLatinList, "NON_LATIN list not found");
  const nonLatin = new Set([...nonLatinList[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]));
  assert.match(source, /if \(NON_LATIN\.includes\(locale\)\) return null;/);
  assert.ok(
    source.indexOf("NON_LATIN.includes(locale)") < source.indexOf("preload("),
    "the NON_LATIN guard must come before any preload call",
  );

  const scriptOf = new Map(
    [...localeSource.matchAll(/^ {2}"?([\w-]+)"?: \{[^}]*?script: "([\w-]+)"/gm)].map((m) => [
      m[1],
      m[2],
    ]),
  );
  assert.ok(scriptOf.size >= 15, "could not read the locale scripts from lib/i18n/locale.ts");

  for (const [locale, script] of scriptOf) {
    if (locale === "ar") {
      assert.ok(!nonLatin.has("ar"), "ar must reach its own Arabic branch, not be skipped");
    } else if (script === "latin") {
      assert.ok(!nonLatin.has(locale), `${locale} is Latin script but is skipped`);
    } else if (script === "cyrillic") {
      // ru keeps a Latin display line (documented in the component), so it takes the Latin preloads.
      assert.equal(locale, "ru", `unexpected Cyrillic locale ${locale}`);
      assert.ok(!nonLatin.has(locale));
    } else {
      assert.ok(
        nonLatin.has(locale),
        `${locale} (${script}) must not get Latin or Arabic preloads`,
      );
    }
  }
  for (const l of nonLatin) assert.ok(scriptOf.has(l), `NON_LATIN names unknown locale ${l}`);
});

test("preload hints are font hints: as font, woff2 type, crossOrigin set", () => {
  const calls = [...source.matchAll(/\bpreload\(([^;]*)\);/g)];
  assert.equal(calls.length, 1, "expected one preload() call, in the loop");
  assert.match(calls[0][1], /as:\s*"font"/);
  assert.match(calls[0][1], /type:\s*"font\/woff2"/);
  assert.match(calls[0][1], /crossOrigin:\s*"anonymous"/);
  assert.match(source, /import \{ preload \} from "react-dom";/);
});

test(`no page emits more than ${MAX_PRELOADS} preload links (budget guard)`, () => {
  assert.ok(latinFiles.length <= MAX_PRELOADS, `Latin path preloads ${latinFiles.length} files`);
  assert.ok(arabicFiles.length <= MAX_PRELOADS, `Arabic path preloads ${arabicFiles.length} files`);
  assert.equal(new Set(latinFiles).size, latinFiles.length, "duplicate Latin preload");
  assert.equal(new Set(arabicFiles).size, arabicFiles.length, "duplicate Arabic preload");
});
