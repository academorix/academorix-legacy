// The surface ladder in the landing's frames (apps/academorix/help/src/internal/standards/ui.md "Surfaces", owner 19 Nov 2026;
// ACA-1635), on today's frame grounds (ACA-2304, owner 26 Nov: "all screens should have white
// background like the others"): no grey bar band, the frame and the stage on the Surface with one edge.
// The mockup system (ACA-2527, owner 28 Nov; ui.md "Surfaces" item 5): a product frame is one ring
// and no shadow; the floating tier carries the one shadow.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../../src/styles/land.css", import.meta.url), "utf8");
const rule = (selector) => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at > -1, `a rule for ${selector}`);
  return css.slice(at, css.indexOf("}", at));
};

test("a browser or window frame is a white surface with one ring and no shadow", () => {
  const frame = rule(".ld-browser");
  assert.match(frame, /background: var\(--surface\)/);
  assert.match(frame, /box-shadow: var\(--fr-ring\);/);
  assert.doesNotMatch(frame, /--fr-shadow/);
});

test("the address bar is on the surface, not a grey band", () => {
  const bar = rule(".ld-bbar");
  assert.match(bar, /background: var\(--surface\)/);
  assert.doesNotMatch(bar, /surface-secondary/);
});

test("the stage is the frame ground, the Surface, with one fine edge and no grey", () => {
  const stage = rule(".ld-stage");
  assert.match(stage, /background: var\(--ld-frame-ground\)/);
  assert.match(stage, /inset 0 0 0 1px var\(--separator\)/);
  assert.doesNotMatch(stage, /surface-secondary/);
  // the frame ground is the Surface in light and in dark, never the grey Surface secondary
  const grounds = [...css.matchAll(/--ld-frame-ground:\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.ok(grounds.length >= 2, "a frame ground for light and for dark");
  for (const g of grounds) assert.equal(g, "var(--surface)");
});
