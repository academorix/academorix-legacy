/** The Website editor's strings load with the editor, not with the console's first page. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { catalogPart, withoutParts } from "../../src/build/catalog-parts.plugin.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the Website editor's strings are a lazy part, except what other screens read", () => {
  const catalog = {
    "console.a": "A",
    "console.websites": "Not the editor",
    "console.website.back": "Back",
    "console.website.field.anchor": "Link name",
    "console.website.shownOnWebsite": "On the website",
    "console.website.oldPage.website.title": "Moved",
    "console.website.oldPage.open": "Open",
  };
  assert.deepEqual(Object.keys(withoutParts(catalog)).sort(), [
    "console.a",
    "console.website.oldPage.open",
    "console.website.oldPage.website.title",
    "console.website.shownOnWebsite",
    "console.websites",
  ]);
  assert.deepEqual(Object.keys(catalogPart(catalog, "website")).sort(), [
    "console.website.back",
    "console.website.field.anchor",
  ]);
});

test("every key the chip and the old-page notice read stays in the first-load catalogue", () => {
  const kept = withoutParts(
    JSON.parse(read("../../../../../packages/figentra/i18n/assets/lang/en.json")),
  );
  const chip = read("../../src/components/website/shown-on-website.tsx");
  const keys = [...chip.matchAll(/"(console\.website\.[\w.]+)"/g)].map((m) => m[1]);
  assert.ok(keys.length > 0);
  for (const key of keys) assert.ok(key in kept, key);
  assert.match(
    read("../../src/components/website/old-page-notice.tsx"),
    /console\.website\.oldPage\./,
  );
  for (const page of ["website", "branding"])
    for (const field of ["title", "body"])
      assert.ok(`console.website.oldPage.${page}.${field}` in kept, `${page}.${field}`);
  assert.ok("console.website.oldPage.open" in kept);
});

test("only the editor's route reads the lazy part, and it wraps the whole route", () => {
  const route = read("../../src/components/website/website-route.tsx");
  assert.match(route, /<WebsiteStrings>\s*<WebsiteRouteBody \/>\s*<\/WebsiteStrings>/);
  const strings = read("../../src/components/website/website-strings.tsx");
  // English is in the editor's chunk; Arabic and Russian are imported when needed.
  assert.match(strings, /^import en from "virtual:catalog-part\/website\/en";$/m);
  for (const lang of ["ar", "ru"])
    assert.match(strings, new RegExp(`import\\("virtual:catalog-part/website/${lang}"\\)`));
  // The loader is the shared one (ACA-2653 R1: the Venue views use it too).
  assert.match(strings, /createPartLoader\("website"/);
  assert.match(strings, /<PartStrings en=\{en\} load=\{load\}>/);
  const shared = read("../../../../../packages/platform/web-ui/src/core/parts/part-strings.tsx");
  // Held until the language's part is in (Suspense via use()), re-asked on a language change.
  assert.match(shared, /useI18n\(\)\.definition\.catalog/);
  assert.match(shared, /use\(load\(code\)\)/);
  // A failed part is an error with Retry (and is asked for again), never raw keys.
  assert.match(shared, /loading\.delete\(catalog\)/);
  assert.match(shared, /<ErrorState error=\{error\.cause\} onRetry=/);
});

test("every language has the same editor keys, but the texts it leaves to English", () => {
  const catalogue = (l) =>
    JSON.parse(read(`../../../../../packages/figentra/i18n/assets/lang/${l}.json`));
  const parts = ["en", "ar", "ru"].map((l) =>
    Object.keys(catalogPart(catalogue(l), "website")).sort(),
  );
  assert.ok(parts[0].length > 100);
  assert.deepEqual(parts[1], parts[0], "ar");
  // Russian has no native review recorded (CTO ruling of 29 Nov 2026, fail closed): its legal,
  // consent and hosting texts (check.config.json legalTexts and fallbackToEnglish, and as on main,
  // hotfix #1136, the generated legal-fallback.keys) leave the catalogue, and WebsiteStrings fills
  // them from the English part.
  const config = JSON.parse(read("../../../../../packages/figentra/i18n/check.config.json"));
  const en = catalogue("en");
  const patterns = [
    ...config.legalTexts.patterns.map((p) => p.match),
    config.fallbackToEnglish.pattern,
  ];
  const named = new Set([...Object.keys(config.legalTexts.keys), ...config.fallbackToEnglish.keys]);
  const fallback = new Set(
    read("../../../../../packages/figentra/i18n/legal-fallback.keys")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#")),
  );
  const leftToEnglish = (k) =>
    named.has(k) ||
    fallback.has(k) ||
    patterns.some((re, i) => new RegExp(re).test(i < patterns.length - 1 ? k : en[k]));
  // The catalogues' Window B home (assets/lang/), as check.config.json names them.
  assert.ok(config.legalTexts.targets.includes("assets/lang/ru.json"));
  const ru = new Set(parts[2]);
  assert.deepEqual(
    parts[2].filter((k) => !parts[0].includes(k)),
    [],
    "ru has no extra key",
  );
  assert.deepEqual(
    parts[0].filter((k) => !ru.has(k) && !leftToEnglish(k)),
    [],
    "ru",
  );
});

test("no screen outside the editor reads a key of the lazy part (it would render as a missing key)", () => {
  const kept = withoutParts(
    JSON.parse(read("../../../../../packages/figentra/i18n/assets/lang/en.json")),
  );
  const root = new URL("../../src/", import.meta.url);
  const files = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const at = new URL(e.name + (e.isDirectory() ? "/" : ""), dir);
      if (e.isDirectory()) {
        // The editor's own folder is wrapped in <WebsiteStrings> (the notice and the chip are
        // checked by name above).
        if (!at.pathname.endsWith("/components/website/") && !at.pathname.endsWith("/src/build/"))
          walk(at); // the build plugins sat in build/ beside src/ until owner rule b moved them
      } else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\./.test(e.name)) files.push(at);
    }
  };
  walk(root);
  const lazy = [];
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    for (const m of text.matchAll(/["'`](console\.website\.[\w.]+)["'`]/g))
      if (!(m[1] in kept)) lazy.push(`${f.pathname.split("/src/")[1]}: ${m[1]}`);
  }
  assert.deepEqual(lazy, []);
});
