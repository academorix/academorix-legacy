import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  barsHeight,
  bucketInvoices,
  bucketRows,
  churnRows,
  cohortShade,
  hasRates,
  rateRows,
  revenueRows,
  topBy,
} from "../report-chart-model";

describe("revenueRows", () => {
  it("keeps minor units and the server's order", () => {
    const rows = revenueRows(
      [
        { month: "2026-08", invoicedMinor: 120_050, collectedMinor: 90_000 },
        { month: "2026-09", invoicedMinor: 0, collectedMinor: 5_000 },
      ],
      (m) => `m:${m}`,
    );
    assert.deepEqual(rows, [
      { month: "m:2026-08", invoiced: 120_050, collected: 90_000 },
      { month: "m:2026-09", invoiced: 0, collected: 5_000 },
    ]);
  });
});

describe("bucketRows and bucketInvoices", () => {
  const buckets = [
    { id: "0_30", label: "0–30 days", amountMinor: 4_000, count: 2 },
    { id: "31_60", label: "31–60 days", amountMinor: 9_000, count: 3 },
  ];
  it("names a bucket through the caller", () => {
    assert.deepEqual(
      bucketRows(buckets, (b) => b.id),
      [
        { bucket: "0_30", amount: 4_000 },
        { bucket: "31_60", amount: 9_000 },
      ],
    );
  });
  it("counts invoices across buckets", () => {
    assert.equal(bucketInvoices(buckets), 5);
    assert.equal(bucketInvoices([]), 0);
  });
});

describe("churnRows and rateRows", () => {
  it("leaves a month with nobody to measure as a gap, not 0", () => {
    const rows = churnRows(
      [
        { month: "2026-08", churnRate: 0.04 },
        { month: "2026-09", churnRate: null },
      ],
      (m) => m,
    );
    assert.equal(rows[1]!.rate, null);
    assert.equal(rows[0]!.rate, 0.04);
  });
  it("maps any entity to a name and a share", () => {
    const rows = rateRows(
      [
        { n: "A", u: 0.5 },
        { n: "B", u: null },
      ],
      (r) => r.n,
      (r) => r.u,
    );
    assert.deepEqual(rows, [
      { name: "A", rate: 0.5 },
      { name: "B", rate: null },
    ]);
  });
  it("says whether there is anything to draw", () => {
    assert.equal(hasRates([{ name: "A", rate: null }]), false);
    assert.equal(hasRates([{ name: "A", rate: 0 }]), true);
    assert.equal(hasRates([]), false);
  });
});

describe("topBy", () => {
  it("returns the highest figure, the first on a tie", () => {
    const rows = [
      { n: "a", v: 0.2 },
      { n: "b", v: 0.9 },
      { n: "c", v: 0.9 },
      { n: "d", v: null },
    ];
    assert.equal(topBy(rows, (r) => r.v)?.n, "b");
  });
  it("is null when no row has a figure", () => {
    assert.equal(
      topBy([{ v: null }], (r) => r.v),
      null,
    );
    assert.equal(
      topBy([], () => 1),
      null,
    );
  });
});

describe("barsHeight", () => {
  it("grows with the bars and never goes below the minimum", () => {
    assert.equal(barsHeight(2), 220);
    assert.equal(barsHeight(10), 440);
    assert.equal(barsHeight(10, 30, 100), 300);
  });
});

describe("cohortShade", () => {
  it("scales a share to the strongest tint", () => {
    assert.equal(cohortShade(1), 45);
    assert.equal(cohortShade(0.5), 23);
    assert.equal(cohortShade(0), 0);
  });
  it("clamps and leaves a gap unshaded", () => {
    assert.equal(cohortShade(1.4), 45);
    assert.equal(cohortShade(-0.2), 0);
    assert.equal(cohortShade(null), null);
    assert.equal(cohortShade(undefined), null);
  });
});
