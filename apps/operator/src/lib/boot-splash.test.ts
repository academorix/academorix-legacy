// The one loading screen (W1): the ops page carries the brand package's splash verbatim.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { SPLASH_CSS, splashHtml } from "../../../../packages/academorix/brand/splash.ts";

const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");

test("index.html inlines the splash styles and markup verbatim", () => {
  assert.ok(html.includes(`<style>${SPLASH_CSS}</style>`));
  assert.ok(html.includes(`<div id="root">${splashHtml()}</div>`));
});
