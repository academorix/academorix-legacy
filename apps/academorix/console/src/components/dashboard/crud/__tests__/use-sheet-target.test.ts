import assert from "node:assert/strict";
import { test } from "node:test";

import { patchParams } from "../use-sheet-target";

test("sets and removes keys, leaving the rest", () => {
  const next = patchParams(new URLSearchParams("a=1&b=2"), { a: null, c: "3" });
  assert.equal(next.toString(), "b=2&c=3");
});

test("an empty string removes a key by default", () => {
  assert.equal(patchParams(new URLSearchParams("a=1"), { a: "" }).has("a"), false);
});

test("an empty string is kept when emptyDeletes is false", () => {
  assert.equal(patchParams(new URLSearchParams("a=1"), { a: "" }, false).get("a"), "");
});

test("the source params are not changed", () => {
  const source = new URLSearchParams("a=1");
  patchParams(source, { a: null });
  assert.equal(source.get("a"), "1");
});
