// The Ops page preview's `?theme=` is honoured only inside a frame.
import assert from "node:assert/strict";
import { test } from "node:test";

import { previewThemeFromSearch } from "../lib/preview-theme.ts";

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
