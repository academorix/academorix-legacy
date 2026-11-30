import assert from "node:assert/strict";
import { test } from "node:test";

import { matchesQuery } from "../picker.function.ts";

test("matches ignoring case and diacritics", () => {
  assert.equal(matchesQuery({ id: "a", label: "Côte d'Ivoire" }, "cote"), true);
  assert.equal(matchesQuery({ id: "a", label: "Purpose" }, "PURP"), true);
});

test("matches Arabic and Russian text, and the extra words", () => {
  assert.equal(matchesQuery({ id: "a", label: "الإمارات" }, "امارات"), true);
  assert.equal(matchesQuery({ id: "a", label: "Россия" }, "росс"), true);
  assert.equal(matchesQuery({ id: "a", label: "Reject", textValue: "decline" }, "decl"), true);
});

test("an empty query matches everything, a miss matches nothing", () => {
  assert.equal(matchesQuery({ id: "a", label: "x" }, "  "), true);
  assert.equal(matchesQuery({ id: "a", label: "x" }, "zz"), false);
});
