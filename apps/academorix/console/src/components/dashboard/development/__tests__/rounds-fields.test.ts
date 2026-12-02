import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AttributeDef } from "@academorix/domain";

import { cellText, changedValues, gridFields, readCell } from "../rounds-fields";

const rating: AttributeDef = {
  key: "pace",
  label: "Pace",
  type: "rating",
  group: "g",
  min: 1,
  max: 99,
};
const time: AttributeDef = { key: "t50", label: "50 free", type: "duration", group: "g" };

describe("readCell", () => {
  it("is undefined when blank, null when unreadable or out of range", () => {
    assert.equal(readCell(rating, ""), undefined);
    assert.equal(readCell(rating, "72"), 72);
    assert.equal(readCell(rating, "100"), null);
    assert.equal(readCell(rating, "0"), null);
    assert.equal(readCell(rating, "7.5"), null);
    assert.equal(readCell(rating, "abc"), null);
  });
  it("reads times", () => {
    assert.equal(readCell(time, "31,42"), 31.42);
    assert.equal(readCell(time, "1:04.10"), 64.1);
    assert.equal(readCell(time, "x"), null);
  });
});

describe("changedValues", () => {
  it("returns only what differs, never blanks, and lists unreadable cells", () => {
    const out = changedValues([rating, time], { pace: 70, t50: 40 }, { pace: "70", t50: "35.5" });
    assert.deepEqual(out, { values: { t50: 35.5 }, invalid: [] });
    assert.deepEqual(changedValues([rating], {}, { pace: "" }), { values: {}, invalid: [] });
    assert.deepEqual(changedValues([rating], {}, { pace: "200" }), {
      values: {},
      invalid: ["pace"],
    });
  });
});

describe("cellText and gridFields", () => {
  it("shows times as m:ss.hh and blank when unset", () => {
    assert.equal(cellText(time, 64.1), "1:04.10");
    assert.equal(cellText(rating, 70), "70");
    assert.equal(cellText(rating, undefined), "");
  });
  it("offers only ratings, numbers and times", () => {
    for (const key of ["football", "swimming", "karate"])
      assert.ok(gridFields(key).every((d) => ["rating", "number", "duration"].includes(d.type)));
  });
});
