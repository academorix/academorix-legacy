import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { minorToText, textToMinor } from "../price-model";

describe("event prices in minor units", () => {
  it("shows minor units as the amount a person types", () => {
    assert.equal(minorToText(15000, "AED"), "150");
    assert.equal(minorToText(50, "USD"), "0.50");
    assert.equal(minorToText(1005, "KWD"), "1.005");
  });
  it("reads a typed amount digit by digit, never through a float", () => {
    assert.equal(textToMinor("150", "AED"), 15000);
    assert.equal(textToMinor("0.5", "USD"), 50);
    assert.equal(textToMinor("1.005", "KWD"), 1005);
    assert.equal(textToMinor("1.005", "AED"), null);
    assert.equal(textToMinor("abc", "AED"), null);
  });
});
