import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { meterView } from "../billing-usage-model";

describe("meterView", () => {
  it("is ok well under the allowance", () => {
    const v = meterView({ used: 10, allowance: 100, cap: null, packsLeft: 0 });
    assert.equal(v.state, "ok");
    assert.equal(v.cap, null);
  });
  it("warns near 80% of the allowance", () => {
    assert.equal(meterView({ used: 80, allowance: 100, cap: null, packsLeft: 0 }).state, "near");
  });
  it("reports use beyond the allowance as covered by packs", () => {
    const v = meterView({ used: 130, allowance: 100, cap: null, packsLeft: 50 });
    assert.equal(v.state, "overAllowance");
    assert.equal(v.overAllowance, 30);
  });
  it("says used up at exactly the allowance, not over it", () => {
    const v = meterView({ used: 100, allowance: 100, cap: null, packsLeft: 0 });
    assert.equal(v.state, "usedUp");
    assert.equal(v.tone, "danger");
    assert.equal(v.overAllowance, 0);
  });
  it("stops at the cap", () => {
    const v = meterView({ used: 150, allowance: 100, cap: 150, packsLeft: 50 });
    assert.equal(v.state, "atCap");
    assert.equal(v.tone, "danger");
    assert.equal(v.capPercent, 100);
  });
  it("treats a cap of 0 as none", () => {
    assert.equal(meterView({ used: 5, allowance: null, cap: 0, packsLeft: 0 }).cap, null);
  });
  it("warns near a cap lower than the allowance", () => {
    assert.equal(meterView({ used: 45, allowance: 100, cap: 50, packsLeft: 0 }).state, "near");
  });
});
