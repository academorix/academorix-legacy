/**
 * Guardrail for the first-screen font preloads: `src/components/land/shell/font-preload.tsx` (the Barlow
 * files on every Latin page, the Arabic files on /ar) and `src/components/land/shell/geist-preload.tsx`
 * (the three Geist files, only on the routes in `GEIST_ROUTES`). The preloads must name files that
 * exist, must be the very files the `@font-face` rules in `src/styles/fonts.css` (the @fontsource CSS it
 * imports) serve for that family and weight, must only run for Latin-script locales (the Arabic
 * locale has its own three faces), must be valid font hints, and must stay inside a byte budget
 * (6 links on a Latin page, 9 on a Geist route). The components are TSX with asset imports, so they
 * cannot be imported in node: this test reads their source text (comments removed first), and every
 * pattern it reads is asserted to have matched, so a reformat fails loudly instead of passing empty.
 * It needs `pnpm install` (it reads the @fontsource files in node_modules). Run:
 * `node --test scripts/__tests__/font-preload.test.mjs`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(WEB, p), "utf8");
/** Source without comments, so a word in a doc comment never matches a pattern. */
const code = (p) =>
  read(p)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const source = code("src/components/land/shell/font-preload.tsx");
const geistSource = code("src/components/land/shell/geist-preload.tsx");
const fontsCss = read("src/styles/fonts.css");
const localeSource = code("src/functions/i18n/locale.function.ts");
const baselineRoutes = new Set(
  read("scripts/route-urls.baseline.txt")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean),
);

/** Links a page may emit: the Latin base (2 Condensed + 4 Barlow), and with the 3 Geist files on a Geist route. */
const BASE_PRELOADS = 6;
const GEIST_PRELOADS = 3;
const MAX_PRELOADS = BASE_PRELOADS + GEIST_PRELOADS;

const FAMILY_OF_PACKAGE = {
  barlow: "Barlow",
  "barlow-condensed": "Barlow Condensed",
  geist: "Geist",
  "geist-mono": "Geist Mono",
  tajawal: "Tajawal",
  changa: "Changa",
};

const Q = `["']`;
/** The names in a comma list of identifiers: `[a, b,\n c]` -> ["a", "b", "c"]. */
const names = (s) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
/** The quoted strings in a list: `["a", 'b']` -> ["a", "b"]. */
const strings = (s) => [...s.matchAll(new RegExp(`${Q}([^"']+)${Q}`, "g"))].map((m) => m[1]);
/** Matches or fails with the name of the pattern that stopped matching. */
const must = (re, text, what) => {
  const m = re.exec(text);
  assert.ok(m, `${what}: the pattern no longer matches the source (was it reformatted?)`);
  return m;
};

/** `import name from "@fontsource/pkg/files/x.woff2"` -> { name: { spec, pkg, file, path } }. */
const imports = new Map();
for (const [, name, spec] of source.matchAll(
  new RegExp(`^\\s*import\\s+(\\w+)\\s+from\\s+${Q}(@fontsource/[^"']+\\.woff2)${Q}\\s*;?`, "gm"),
)) {
  const m = /^@fontsource\/([^/]+)\/files\/([^/]+)\.woff2$/.exec(spec);
  assert.ok(m, `${spec} is not an @fontsource files/ path`);
  imports.set(name, { spec, pkg: m[1], file: m[2], path: join(WEB, "node_modules", spec) });
}

/** The two arrays in `locale === "ar" ? [...] : [...]`. */
const branch = must(
  /locale\s*===\s*"ar"\s*\?\s*\[([^\]]*)\]\s*:\s*\[([^\]]*)\]/,
  source,
  "the Arabic / Latin file arrays",
);
const arabicFiles = names(branch[1]);
const latinFiles = names(branch[2]);

/** The three files handed to the Geist component: `<GeistPreload files={[a, b, c].map(url)} />`. */
const geistFiles = names(
  must(/<GeistPreload\s+files=\{\s*\[([^\]]*)\]/, source, "the Geist file list")[1],
);

/** The routes the Geist faces are preloaded on. */
const geistRoutes = strings(
  must(/export\s+const\s+GEIST_ROUTES[^=]*=\s*\[([^\]]*)\]/, geistSource, "GEIST_ROUTES")[1],
);

/** Every woff2 an @font-face rule in the @fontsource CSS imported by fonts.css points at. */
const faces = new Map();
const stylesheets = [
  ...fontsCss.matchAll(new RegExp(`@import\\s+${Q}(@fontsource/[^"']+\\.css)${Q}`, "g")),
].map((m) => m[1]);
for (const spec of stylesheets) {
  const cssPath = join(WEB, "node_modules", spec);
  assert.ok(
    existsSync(cssPath),
    `${spec} (imported by src/styles/fonts.css) is missing: run pnpm install`,
  );
  const css = readFileSync(cssPath, "utf8");
  for (const [, body] of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const family = /font-family:\s*['"]([^'"]+)['"]/.exec(body)?.[1];
    const weight = /font-weight:\s*(\d+)/.exec(body)?.[1];
    const style = /font-style:\s*(\w+)/.exec(body)?.[1];
    const url = /url\(([^)]+\.woff2)\)\s*format\(['"]woff2['"]\)/.exec(body)?.[1];
    if (!family || !weight || !style || !url) continue;
    const file = join(dirname(cssPath), url.replace(/['"]/g, ""));
    assert.ok(existsSync(file), `${spec}: ${url} is missing on disk: run pnpm install`);
    faces.set(realpathSync(file), { family, weight, style, spec });
  }
}

test("the component sources have the shape this test reads", () => {
  assert.ok(imports.size >= 9, `expected the font imports, found ${imports.size}`);
  assert.ok(arabicFiles.length > 0 && latinFiles.length > 0 && geistFiles.length > 0);
  assert.ok(
    stylesheets.length >= 10,
    `only ${stylesheets.length} @fontsource stylesheets in fonts.css`,
  );
  assert.ok(faces.size >= 10, `only ${faces.size} @font-face woff2 files found`);
  const used = [...arabicFiles, ...latinFiles, ...geistFiles];
  for (const n of used) {
    assert.ok(imports.has(n), `${n} is preloaded but not imported from @fontsource`);
  }
  for (const n of imports.keys()) {
    assert.ok(used.includes(n), `${n} is imported but never preloaded`);
  }
});

test("every preloaded font file exists where the bundler reads it", () => {
  for (const [name, f] of imports) {
    assert.ok(existsSync(f.path), `${name}: ${f.spec} is missing on disk: run pnpm install`);
    assert.ok(readFileSync(f.path).length > 1000, `${name}: ${f.spec} is empty`);
  }
});

test("each preloaded file is the file a fonts.css @font-face rule serves for that family, weight and style", () => {
  for (const [name, f] of imports) {
    const face = faces.get(realpathSync(f.path));
    assert.ok(face, `${name}: no @font-face rule in src/styles/fonts.css points at ${f.spec}`);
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
  for (const n of [...latinFiles, ...geistFiles])
    assert.match(imports.get(n).file, /-latin-/, `${n} is not a Latin subset`);
  for (const n of arabicFiles)
    assert.match(imports.get(n).file, /-arabic-/, `${n} is not an Arabic subset`);
});

test("Barlow is on every Latin page and Geist is on the listed routes only", () => {
  // The Latin base is exactly the 2 Condensed + 4 Barlow faces, and no Geist face.
  assert.equal(latinFiles.length, BASE_PRELOADS, "the Latin base is 2 Condensed + 4 Barlow files");
  assert.deepEqual(latinFiles.map((n) => imports.get(n).pkg).sort(), [
    "barlow",
    "barlow",
    "barlow",
    "barlow",
    "barlow-condensed",
    "barlow-condensed",
  ]);
  // The Geist component gets exactly the three faces the hero frames draw.
  assert.deepEqual(geistFiles.map((n) => imports.get(n).file).sort(), [
    "geist-latin-500-normal",
    "geist-latin-700-normal",
    "geist-mono-latin-400-normal",
  ]);
  assert.equal(geistFiles.length, GEIST_PRELOADS);
  // It is rendered after the Arabic return, so /ar never gets it.
  const arabicReturn = must(
    /if\s*\(\s*locale\s*===\s*"ar"\s*\)\s*return\s+null\s*;?/,
    source,
    "the Arabic return",
  );
  assert.ok(
    arabicReturn.index < source.indexOf("<GeistPreload"),
    "the Arabic return must precede <GeistPreload>",
  );
  // The component preloads only when the path is on the list, after the locale prefix is removed.
  assert.match(geistSource, /stripLocale\(\s*usePathname\(\)/);
  const gate = must(/GEIST_ROUTES\s*\.includes\(/, geistSource, "the route gate");
  assert.ok(
    gate.index < geistSource.indexOf("preload("),
    "the route gate must come before the preload call",
  );
  // The route list: product pages that exist, written without a language prefix, each once.
  assert.ok(geistRoutes.length >= 1, "GEIST_ROUTES is empty");
  assert.equal(new Set(geistRoutes).size, geistRoutes.length, "duplicate Geist route");
  for (const r of geistRoutes) {
    assert.match(r, /^\/[a-z0-9-]+(\/[a-z0-9-]+)*$/, `${r} is not a plain site path`);
    assert.ok(baselineRoutes.has(r), `${r} is not a route in scripts/route-urls.baseline.txt`);
  }
  assert.ok(geistRoutes.length <= 6, "the Geist list should stay short: only measured routes");
});

test("the preload runs for Latin-script locales only, and never for the other scripts", () => {
  const nonLatinList = must(/const\s+NON_LATIN[^=]*=\s*\[([^\]]*)\]/, source, "NON_LATIN");
  const nonLatin = new Set(strings(nonLatinList[1]));
  assert.ok(nonLatin.size >= 6, "NON_LATIN lost entries");
  const guard = must(
    /if\s*\(\s*NON_LATIN\s*\.includes\(\s*locale\s*\)\s*\)\s*return\s+null\s*;?/,
    source,
    "the NON_LATIN guard",
  );
  assert.ok(
    guard.index < source.indexOf("preload("),
    "the NON_LATIN guard must come before any preload call",
  );

  const listed = strings(
    must(/export\s+const\s+LOCALES\s*=\s*\[([^\]]*)\]/, localeSource, "LOCALES")[1],
  );
  const scriptOf = new Map(
    [
      ...localeSource.matchAll(
        new RegExp(
          `^\\s*${Q}?([\\w-]+)${Q}?\\s*:\\s*\\{[^}]*?script\\s*:\\s*${Q}([\\w-]+)${Q}`,
          "gm",
        ),
      ),
    ].map((m) => [m[1], m[2]]),
  );
  assert.equal(
    scriptOf.size,
    listed.length,
    `read ${scriptOf.size} locale scripts, but LOCALES lists ${listed.length}`,
  );
  for (const l of listed) assert.ok(scriptOf.has(l), `no script found for locale ${l}`);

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
  for (const [file, text] of [
    ["font-preload.tsx", source],
    ["geist-preload.tsx", geistSource],
  ]) {
    const calls = [...text.matchAll(/\bpreload\(([\s\S]*?\})\s*\)/g)];
    assert.equal(calls.length, 1, `${file}: expected one preload() call, in the loop`);
    assert.match(calls[0][1], /as:\s*"font"/, file);
    assert.match(calls[0][1], /type:\s*"font\/woff2"/, file);
    assert.match(calls[0][1], /crossOrigin:\s*"anonymous"/, file);
    assert.match(text, /import\s*\{\s*preload\s*\}\s*from\s*["']react-dom["']/, file);
  }
});

test(`no page emits more than ${MAX_PRELOADS} preload links (budget guard): ${BASE_PRELOADS} on a Latin page, ${MAX_PRELOADS} on a Geist route`, () => {
  assert.equal(
    latinFiles.length,
    BASE_PRELOADS,
    `a Latin page preloads ${latinFiles.length} files`,
  );
  assert.ok(
    latinFiles.length + geistFiles.length <= MAX_PRELOADS,
    "a Geist route exceeds the budget",
  );
  assert.ok(arabicFiles.length <= MAX_PRELOADS, `Arabic path preloads ${arabicFiles.length} files`);
  assert.equal(new Set(latinFiles).size, latinFiles.length, "duplicate Latin preload");
  assert.equal(new Set(geistFiles).size, geistFiles.length, "duplicate Geist preload");
  assert.equal(new Set(arabicFiles).size, arabicFiles.length, "duplicate Arabic preload");
  assert.equal(
    new Set([...latinFiles, ...geistFiles]).size,
    latinFiles.length + geistFiles.length,
    "a file is both a base and a Geist preload",
  );
});
