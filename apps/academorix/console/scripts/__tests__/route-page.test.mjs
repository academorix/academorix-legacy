#!/usr/bin/env node
/* T16: the page behind a route-overlay drawer keeps its own help and tips. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { pageUnderOverlays } from "../../src/components/dashboard/help/route-page-model.ts";

const help = { "/": "overview", "/teams": "teams", "/settings": "settings" };
const lookup = (p) => help[p];

test("a drawer route reads the page it is open on", () => {
  assert.equal(pageUnderOverlays(["/", "/", "/teams", "/teams/import"], lookup), "teams");
  assert.equal(pageUnderOverlays(["/", "/teams", "/teams/t1/edit/"], lookup), "teams");
  assert.equal(pageUnderOverlays(["/", "/teams"], lookup), "teams");
});

test("never walks into a layout: the shell root or settings", () => {
  assert.equal(pageUnderOverlays(["/", "/", "/academy/facilities"], lookup), undefined);
  assert.equal(pageUnderOverlays(["/", "/settings", "/settings/numbering"], lookup), undefined);
  assert.equal(pageUnderOverlays(["/", "/settings"], lookup), "settings");
  assert.equal(pageUnderOverlays(["/", "/"], lookup), "overview");
});
