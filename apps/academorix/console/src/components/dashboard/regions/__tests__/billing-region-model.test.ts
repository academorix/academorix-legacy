import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseCountries, parsePercent } from "../billing-region-model";

describe("billing region form", () => {
  it("reads a tax percent as whole basis points", () => {
    assert.equal(parsePercent("5"), 500);
    assert.equal(parsePercent("7.5"), 750);
    assert.equal(parsePercent(" 15 "), 1500);
    assert.equal(parsePercent("0"), 0);
    assert.equal(parsePercent("100"), 10_000);
    assert.equal(parsePercent("0.01"), 1);
  });

  it("refuses a rate over 100%, more than two decimals, a sign or text", () => {
    for (const bad of ["", "100.01", "101", "5.555", "-5", "five", "5%"])
      assert.equal(parsePercent(bad), null, bad);
  });

  it("splits countries on commas and spaces and upper-cases them", () => {
    assert.deepEqual(parseCountries("ae, SA  kw"), ["AE", "SA", "KW"]);
    assert.deepEqual(parseCountries(" , "), []);
  });
});
