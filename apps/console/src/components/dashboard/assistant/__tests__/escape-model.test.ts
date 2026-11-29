import assert from "node:assert/strict";
import { test } from "node:test";
import { escapeFellToPage } from "../escape-model.ts";

const base = { key: "Escape", defaultPrevented: false, targetIsPage: true, panelOnTop: true };

test("Escape on the page body with the Assistant on top closes it", () => {
  assert.equal(escapeFellToPage(base), true);
});
test("focus inside the dialog: react-aria's own handler closes it, not this one", () => {
  assert.equal(escapeFellToPage({ ...base, targetIsPage: false }), false);
});
test("a stacked drawer above keeps its own Escape", () => {
  assert.equal(escapeFellToPage({ ...base, panelOnTop: false }), false);
});
test("an Escape already handled (a picker, a dirty prompt) is left alone", () => {
  assert.equal(escapeFellToPage({ ...base, defaultPrevented: true }), false);
});
test("other keys never close", () => {
  assert.equal(escapeFellToPage({ ...base, key: "Enter" }), false);
});
