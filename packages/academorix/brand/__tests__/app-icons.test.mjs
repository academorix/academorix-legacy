// The app icon family (ACA-2603; apps/academorix/docs/src/internal/standards/ui.md "App icon tile"): 25 tiles, one per app of
// board AppsStoreIcons, each the shared frame plus one object painted in illustration tones only,
// on the corner token the brand keeps for the app tile alone.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  APPS_AND_PLANS_TILE,
  APP_ICONS,
  APP_ICON_BACKDROP,
  APP_ICON_FRAME,
  APP_ICON_NAMES,
  appIconVar,
  isAppIconName,
} from "../src/core/app-icons.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("the family is the board's 25 apps, each named once and drawn", () => {
  assert.equal(APP_ICON_NAMES.length, 25);
  assert.equal(new Set(APP_ICON_NAMES).size, 25);
  assert.deepEqual(Object.keys(APP_ICONS).sort(), [...APP_ICON_NAMES].sort());
  for (const name of APP_ICON_NAMES) {
    assert.match(name, /^[a-z]+(?:-[a-z]+)*$/, name);
    const art = APP_ICONS[name];
    const shapes = art.lean.length + (art.glyph?.shapes.length ?? 0);
    assert.ok(shapes > 0, `${name} has an object`);
  }
  for (const name of ["own-domain", "text-messages", "payments", "wearables", "developer-api"])
    assert.ok(isAppIconName(name), name);
  assert.equal(isAppIconName("rocket"), false);
});

test("colours come only from the illustration tokens; a glyph takes the primary tone", () => {
  const css = read("../assets/css/illustrations.css");
  for (const name of APP_ICON_NAMES) {
    const art = APP_ICONS[name];
    for (const shape of art.lean) {
      const tone = shape.fill ?? shape.stroke;
      assert.ok(tone, `${name}: a shape on the lean names its tone`);
      assert.ok(css.includes(`--illustration-${tone}:`), `${name}: --illustration-${tone}`);
      for (const k of Object.keys(shape.attrs)) assert.notEqual(k, "style", name);
      if (shape.attrs.fill) assert.equal(shape.attrs.fill, "none", `${name}: no literal colour`);
      assert.ok(!("stroke" in shape.attrs), `${name}: no literal stroke colour`);
    }
    for (const shape of art.glyph?.shapes ?? []) {
      assert.equal(shape.fill, undefined, name);
      assert.equal(shape.stroke, undefined, name);
      assert.ok(!("fill" in shape.attrs) && !("stroke" in shape.attrs), name);
    }
  }
  for (const b of APP_ICON_BACKDROP)
    assert.ok(css.includes(`--illustration-${b.tone}:`), `backdrop ${b.tone}`);
  assert.equal(appIconVar("primary"), "var(--illustration-primary)");
});

test("the shared frame: the lean, the bars from 40 px, the small view for 32 px and below", () => {
  assert.equal(APP_ICON_FRAME.viewBox, "0 0 280 280");
  assert.equal(APP_ICON_FRAME.smallViewBox, "46 50 190 190");
  assert.equal(APP_ICON_FRAME.lean, "translate(21.16 0) skewX(-10)");
  assert.equal(APP_ICON_FRAME.barsFrom, 40);
  assert.equal(APP_ICON_BACKDROP.length, 7);
  assert.equal(APP_ICON_BACKDROP.filter((b) => b.tone === "backdrop").length, 4);
  // only the email sender's pictogram carries its own bars
  assert.deepEqual(
    APP_ICON_NAMES.filter((n) => APP_ICONS[n].ownBars),
    ["own-email-sender"],
  );
});

test("the tile's corner is the brand's app tile radius, 22.5 %", () => {
  assert.match(read("../assets/css/tokens.css"), /--radius-app-tile:\s*22\.5%;/);
});

test("the store's apps and plans tile (ACA-2607) is the unit pictogram on the frame, not an app", () => {
  assert.equal(isAppIconName("apps-and-plans"), false);
  assert.ok(!APP_ICON_NAMES.includes("apps-and-plans"));
  assert.deepEqual(APPS_AND_PLANS_TILE.lean, []);
  assert.equal(APPS_AND_PLANS_TILE.ownBars, undefined);
  assert.equal(APPS_AND_PLANS_TILE.glyph?.transform, "translate(62 46) scale(6.6)");
  // Four squares on the lean of the pictogram: one with a cut-out, three solid.
  const shapes = APPS_AND_PLANS_TILE.glyph?.shapes ?? [];
  assert.equal(shapes.length, 4);
  assert.equal(shapes[0]?.attrs.fillRule, "evenodd");
  for (const shape of shapes) {
    assert.equal(shape.fill, undefined, "a glyph takes the primary tone from the tile");
    assert.equal(shape.stroke, undefined);
  }
});
