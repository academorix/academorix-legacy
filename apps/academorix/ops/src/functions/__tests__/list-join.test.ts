// Names in a line take the separator of the language: the Arabic comma in Arabic, never a Latin one.
import assert from "node:assert/strict";
import { test } from "node:test";

import { listJoin } from "../list-join.function.ts";

test("English and Russian use the plain comma", () => {
  assert.equal(listJoin(["Hero", "Branches"], "en"), "Hero, Branches");
  assert.equal(listJoin(["Hero", "Branches"], "ru"), "Hero, Branches");
});

test("Arabic uses the Arabic comma", () => {
  assert.equal(listJoin(["الواجهة", "الفروع", "البرامج"], "ar"), "الواجهة، الفروع، البرامج");
  assert.equal(listJoin(["الفروع"], "ar"), "الفروع");
});
