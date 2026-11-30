import assert from "node:assert/strict";
import { test } from "node:test";

import { academySize, sizeFromCount, sizeLayout } from "../scale-sizes-model.ts";

test("the saved band is the size", () => {
  assert.equal(academySize({ profileAnswers: { athletes: "201_500" } }), "large");
  assert.equal(academySize({ profileAnswers: { athletes: "over_500" } }), "network");
});

test("the band wins over the server count", () => {
  assert.equal(
    academySize({ profileAnswers: { athletes: "up_to_50" }, athleteCount: 900 }),
    "small",
  );
});

test("the server count is read against the band edges", () => {
  assert.equal(sizeFromCount(50), "small");
  assert.equal(sizeFromCount(51), "medium");
  assert.equal(sizeFromCount(500), "large");
  assert.equal(sizeFromCount(501), "network");
});

test("no answer, no size, default layout", () => {
  assert.equal(academySize({ profileAnswers: { athletes: "lots" }, athleteCount: null }), null);
  assert.equal(sizeFromCount(-1), null);
  assert.equal(sizeFromCount(Number.NaN), null);
  assert.deepEqual(sizeLayout(null).order, ["athletes", "staff", "families"]);
});

test("every size lists each next step once", () => {
  for (const s of ["small", "medium", "large", "network"] as const)
    assert.deepEqual([...sizeLayout(s).order].sort(), ["athletes", "families", "staff"]);
});
