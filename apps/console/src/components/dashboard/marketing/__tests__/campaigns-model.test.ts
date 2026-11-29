import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { monthRangeProblem, problemCount, rate, resultsAttention } from "../campaigns-model";

describe("campaign results rules", () => {
  it("counts failed and skipped together", () => {
    assert.equal(problemCount({ failed: 2, skipped: 3 }), 5);
  });
  it("flags failures above skips", () => {
    assert.equal(resultsAttention({ failed: 1, skipped: 4 }), "warning");
    assert.equal(resultsAttention({ failed: 0, skipped: 4 }), "review");
    assert.equal(resultsAttention({ failed: 0, skipped: 0 }), null);
  });
  it("never divides by zero", () => {
    assert.equal(rate(3, 0), 0);
    assert.equal(rate(1, 4), 0.25);
    assert.equal(rate(9, 4), 1);
  });
});

describe("monthRangeProblem", () => {
  it("accepts open and ordered ranges", () => {
    assert.equal(monthRangeProblem("", ""), null);
    assert.equal(monthRangeProblem("2026-01", ""), null);
    assert.equal(monthRangeProblem("2026-01", "2026-01"), null);
  });
  it("rejects bad months and reversed order", () => {
    assert.equal(monthRangeProblem("2026-13", ""), "from-invalid");
    assert.equal(monthRangeProblem("", "26-01"), "to-invalid");
    assert.equal(monthRangeProblem("2026-05", "2026-02"), "order");
  });
});
