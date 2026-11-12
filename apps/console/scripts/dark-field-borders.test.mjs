#!/usr/bin/env node
/*
 * Row 3.7 (WCAG 1.4.11): in the console's dark mode a field's edge must be visible. The dark
 * block in src/styles.css ("Dark-mode field borders") draws the edge with theme tokens; this test
 * reads that block and checks each colour it uses against the real dark palette
 * (@academorix/theming baselineTokens("dark")):
 *   - the resting edge is >= 3:1 against the page and against the field fill;
 *   - the hover and focus edges are >= 3:1 against the page;
 *   - the edge is 1px wide.
 *   node --test scripts/dark-field-borders.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const MIN_NON_TEXT_RATIO = 3;

let server;
let theming;
before(async () => {
  server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
    // Structure Wave D: workspace packages resolve to src/ through the `academorix-source` condition.
    ssr: { resolve: { conditions: ["academorix-source", "node", "development|production"] } },
  });
  theming = await server.ssrLoadModule("@academorix/theming");
});
after(async () => {
  await server?.close();
});

/** The declarations of the one rule in styles.css that sets `--field-border`, dark scope. */
function darkFieldBorderDeclarations() {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const rule = rules.find(
    ([, selector, body]) =>
      /--field-border:/.test(body) && /\.dark\b/.test(selector) && !/:not\(/.test(selector),
  );
  assert.ok(rule, "styles.css has a .dark rule that sets --field-border");
  const decls = new Map();
  for (const m of rule[2].matchAll(/--([\w-]+):\s*([^;]+);/g)) decls.set(m[1], m[2].trim());
  return decls;
}

/** Resolve `var(--token)` against the dark palette; anything else is a literal colour. */
function resolve(value, palette) {
  const v = /^var\(--([\w-]+)\)$/.exec(value);
  if (!v) return value;
  assert.ok(palette[v[1]], `dark palette has --${v[1]}`);
  return palette[v[1]];
}

test("dark field border is one visible pixel", () => {
  const decls = darkFieldBorderDeclarations();
  assert.equal(decls.get("field-border-width"), "1px");
});

test("dark field border meets 3:1 against the page and the field fill", () => {
  const decls = darkFieldBorderDeclarations();
  const palette = theming.baselineTokens("dark");
  const color = (name) => theming.toOklch(resolve(decls.get(name), palette));
  const page = theming.toOklch(palette.background);
  const field = theming.toOklch(palette["field-background"]);
  const border = color("field-border");
  const pageRatio = theming.contrastRatio(border, page);
  const fieldRatio = theming.contrastRatio(border, field);
  assert.ok(
    pageRatio >= MIN_NON_TEXT_RATIO,
    `resting border vs page ${pageRatio.toFixed(2)}:1 (need ${MIN_NON_TEXT_RATIO}:1)`,
  );
  assert.ok(
    fieldRatio >= MIN_NON_TEXT_RATIO,
    `resting border vs field ${fieldRatio.toFixed(2)}:1 (need ${MIN_NON_TEXT_RATIO}:1)`,
  );
});

test("dark hover and focus edges meet 3:1 against the page", () => {
  const decls = darkFieldBorderDeclarations();
  const palette = theming.baselineTokens("dark");
  const page = theming.toOklch(palette.background);
  for (const name of ["field-border-hover", "field-border-focus"]) {
    const ratio = theming.contrastRatio(theming.toOklch(resolve(decls.get(name), palette)), page);
    assert.ok(ratio >= MIN_NON_TEXT_RATIO, `${name} vs page ${ratio.toFixed(2)}:1`);
  }
});

/* Light scope (2026-11 colour audit): the rule whose selector is :not(.dark). */
function lightFieldBorderDeclarations() {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const rule = rules.find(
    ([, selector, body]) => /--field-border:/.test(body) && /:not\(\.dark\)/.test(selector),
  );
  assert.ok(rule, "styles.css has a light rule that sets --field-border");
  const decls = new Map();
  for (const m of rule[2].matchAll(/--([\w-]+):\s*([^;]+);/g)) decls.set(m[1], m[2].trim());
  return decls;
}

test("light field border is one visible pixel", () => {
  assert.equal(lightFieldBorderDeclarations().get("field-border-width"), "1px");
});

test("light field border meets 3:1 against the page, the surface and the field fill", () => {
  const decls = lightFieldBorderDeclarations();
  const palette = theming.baselineTokens("light");
  const border = theming.toOklch(resolve(decls.get("field-border"), palette));
  for (const name of ["background", "surface", "field-background"]) {
    const ratio = theming.contrastRatio(border, theming.toOklch(palette[name]));
    assert.ok(ratio >= MIN_NON_TEXT_RATIO, `light edge vs ${name} ${ratio.toFixed(2)}:1`);
  }
});

test("light hover and focus edges meet 3:1 against the page and the field fill", () => {
  const decls = lightFieldBorderDeclarations();
  const palette = theming.baselineTokens("light");
  for (const name of ["field-border-hover", "field-border-focus"]) {
    const edge = theming.toOklch(resolve(decls.get(name), palette));
    for (const bg of ["background", "field-background"]) {
      const ratio = theming.contrastRatio(edge, theming.toOklch(palette[bg]));
      assert.ok(ratio >= MIN_NON_TEXT_RATIO, `${name} vs ${bg} ${ratio.toFixed(2)}:1`);
    }
  }
});
