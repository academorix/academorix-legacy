import assert from "node:assert/strict";
import { test } from "node:test";

import { CARTO_STYLES, httpsStyleUrl, resolveMapStyles } from "../map-style.ts";

test("nothing set: CARTO's styles, as before", () => {
  assert.deepEqual(resolveMapStyles(undefined, undefined), CARTO_STYLES);
});

test("our own https styles win, each theme on its own", () => {
  const mine = "https://tiles.academorix.example/style-light.json";
  assert.deepEqual(resolveMapStyles(mine, undefined), { light: mine, dark: CARTO_STYLES.dark });
  assert.deepEqual(resolveMapStyles(undefined, mine), { light: CARTO_STYLES.light, dark: mine });
});

test("anything that is not a plain https URL is ignored", () => {
  for (const bad of [
    "",
    "   ",
    "http://tiles.example/style.json",
    "//tiles.example/style.json",
    "javascript:alert(1)",
    "data:application/json,{}",
    "https://user:pass@tiles.example/style.json",
    "not a url",
    42,
    null,
    {},
  ])
    assert.equal(httpsStyleUrl(bad), null, String(bad));
  assert.deepEqual(resolveMapStyles("http://x.example/s.json", "nope"), CARTO_STYLES);
});

test("surrounding spaces are trimmed", () => {
  assert.equal(httpsStyleUrl("  https://tiles.example/s.json "), "https://tiles.example/s.json");
});
