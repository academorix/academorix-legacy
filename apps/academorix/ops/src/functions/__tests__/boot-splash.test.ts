// The one loading screen (W1): the ops page carries the brand package's splash verbatim.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  SPLASH_CSS,
  splashHtml,
} from "../../../../../../packages/academorix/brand/src/core/splash.ts";

const html = readFileSync(new URL("../../../index.html", import.meta.url), "utf8");

test("index.html inlines the splash styles and markup verbatim", () => {
  assert.ok(html.includes(`<style>${SPLASH_CSS}</style>`));
  assert.ok(html.includes(`<div id="root">${splashHtml()}</div>`));
});

test("no white can show around the splash: the document is the theme surface before any stylesheet", () => {
  // Zero-specificity pre-paint rules: the page background and colour scheme for light and night,
  // and no body margin (the frame seen on refresh was the 8px default margin on a white page).
  assert.ok(SPLASH_CSS.includes(":where(html){background:#f9fbf5;color-scheme:light}"));
  assert.ok(SPLASH_CSS.includes(":where(html.dark){background:#090b08;color-scheme:dark}"));
  assert.ok(SPLASH_CSS.includes(":where(body){margin:0}"));
  // The saved theme is applied before the styles are read.
  assert.ok(html.indexOf("academorix.ops.theme") < html.indexOf("<style>"));
});

test("the backdrop is fixed to the viewport and never scales; only the track moves", () => {
  assert.ok(SPLASH_CSS.includes(".boot-splash{position:fixed;inset:0;"));
  const splashRule = SPLASH_CSS.match(/\.boot-splash\{[^}]*\}/)![0];
  assert.ok(!/animation|transition|transform|scale/.test(splashRule));
  // The one animation is the track's sweep, and reduced motion stops it.
  assert.equal(SPLASH_CSS.match(/animation:/g)?.length, 2);
  assert.ok(
    SPLASH_CSS.includes("@media (prefers-reduced-motion:reduce){.boot-track b{animation:none"),
  );
  assert.ok(!/scale\(/.test(SPLASH_CSS));
});
