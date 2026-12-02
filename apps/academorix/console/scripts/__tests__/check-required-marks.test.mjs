#!/usr/bin/env node
/* ui.md 5g.6: a required field's label carries no asterisk; isRequired keeps aria-required. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { findRequiredMarks, takesAsteriskOff, treeProblems } from "../check-required-marks.mjs";

test("every way of drawing an asterisk mark is reported", () => {
  for (const src of [
    `<Label className="after:content-['*']">Name</Label>`,
    `.req::after { content: "*"; }`,
    `<Label>Name <span className="text-danger">*</span></Label>`,
    `<Label>Name{" "}{"*"}</Label>`,
  ])
    assert.equal(findRequiredMarks(src).length, 1, src);
});

test("a required field without a mark, a route wildcard and comments pass", () => {
  const src = `
/* HeroUI draws "*" after the label: content: "*" is taken off in controls.css. */
const routes = [{ path: "*", element: <NotFound /> }];
<TextField isRequired name="name"><Label>Name</Label><Input /></TextField>
<Label>Phone <span className="font-normal text-muted">{t("console.form.optional")}</span></Label>`;
  assert.deepEqual(findRequiredMarks(src), []);
});

test("the shared C look takes HeroUI's asterisk off, outside the cascade layers", () => {
  const rule = `.label--required::after,\n[data-required="true"] > .label::after {\n  content: none;\n}`;
  assert.equal(takesAsteriskOff(`@layer components { .a { color: red; } }\n${rule}`), true);
  // Inside a layer it loses to HeroUI's components-layer rule (a heavier selector): not enough.
  assert.equal(takesAsteriskOff(`@layer components {\n${rule}\n}`), false);
  assert.equal(takesAsteriskOff(`.label { color: red; }`), false);
});

test("the console draws no required mark, and the C look carries the rule", () => {
  assert.deepEqual(treeProblems(), []);
});
