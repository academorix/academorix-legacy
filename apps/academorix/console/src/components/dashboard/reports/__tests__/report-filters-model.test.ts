import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { defaultPeriod, isRangeReady, rangeProblem, withPeriod } from "../report-filters-model";

describe("defaultPeriod", () => {
  it("reads the long run for revenue and retention", () => {
    assert.equal(defaultPeriod("revenue"), "6m");
    assert.equal(defaultPeriod("retention"), "6m");
  });
  it("opens on four weeks for the rest", () => {
    assert.equal(defaultPeriod("attendance"), "4w");
    assert.equal(defaultPeriod("arrears"), "4w");
  });
});

describe("rangeProblem and isRangeReady", () => {
  it("has nothing to check for a fixed period", () => {
    assert.equal(rangeProblem({ period: "4w" }), null);
    assert.equal(isRangeReady({ period: "ytd", from: "nonsense" }), true);
  });
  it("waits while a day is missing or half typed", () => {
    assert.equal(rangeProblem({ period: "custom" }), "missing");
    assert.equal(rangeProblem({ period: "custom", from: "2026-09-01" }), "missing");
    assert.equal(rangeProblem({ period: "custom", from: "2026-09-01", to: "2026-09-" }), "missing");
    assert.equal(isRangeReady({ period: "custom", from: "2026-09-01" }), false);
  });
  it("flags an end before the start", () => {
    assert.equal(rangeProblem({ period: "custom", from: "2026-09-10", to: "2026-09-01" }), "order");
  });
  it("accepts one day and a normal range", () => {
    assert.equal(rangeProblem({ period: "custom", from: "2026-09-10", to: "2026-09-10" }), null);
    assert.equal(isRangeReady({ period: "custom", from: "2026-09-01", to: "2026-09-28" }), true);
  });
});

describe("withPeriod", () => {
  const f = { period: "custom", from: "2026-09-01", to: "2026-09-28", sportKey: "x" };
  it("forgets the days when leaving custom", () => {
    const next = withPeriod(f, "4w");
    assert.equal(next.period, "4w");
    assert.equal(next.from, undefined);
    assert.equal(next.to, undefined);
    assert.equal(next.sportKey, "x");
  });
  it("keeps the days when going to or staying on custom", () => {
    const next = withPeriod({ period: "4w", from: "2026-09-01" }, "custom");
    assert.equal(next.period, "custom");
    assert.equal(next.from, "2026-09-01");
  });
});
