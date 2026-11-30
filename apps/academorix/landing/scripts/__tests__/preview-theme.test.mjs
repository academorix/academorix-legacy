// The Ops page preview's `?theme=` is honoured only inside a frame.
import assert from "node:assert/strict";
import { test } from "node:test";

import { previewThemeFromSearch } from "../../src/functions/preview-theme.function.ts";

test("a framed page takes light or dark from the query", () => {
  assert.equal(previewThemeFromSearch("?theme=dark", true), "dark");
  assert.equal(previewThemeFromSearch("?x=1&theme=light", true), "light");
});

test("a page in its own tab ignores the parameter", () => {
  assert.equal(previewThemeFromSearch("?theme=dark", false), null);
});

test("any other word, or none, asks for nothing", () => {
  for (const s of ["", "?theme=", "?theme=system", "?theme=DARK", "?theme=dark%20x", "?mode=dark"])
    assert.equal(previewThemeFromSearch(s, true), null, s);
});

test("the framed theme is forced, never saved to storage", async () => {
  const { readFileSync } = await import("node:fs");
  const hook = readFileSync(new URL("../../src/app/preview-theme.tsx", import.meta.url), "utf8");
  const providers = readFileSync(new URL("../../src/app/providers.tsx", import.meta.url), "utf8");
  // setTheme would write the choice to localStorage; forcedTheme only paints it.
  assert.doesNotMatch(hook, /\bsetTheme\b|\buseTheme\b|localStorage/);
  assert.match(providers, /forcedTheme=\{forcedTheme \?\? undefined\}/);
  assert.match(providers, /usePreviewTheme\(\)/);
});
