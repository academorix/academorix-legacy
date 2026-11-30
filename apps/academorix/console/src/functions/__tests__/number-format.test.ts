import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { numberExample, numberLocaleFor, plainNumber } from "../number-format.function";

describe("number-format", () => {
  it("follows the UI language by default", () => {
    assert.equal(numberLocaleFor("locale", "ar-AE-u-nu-arab"), "ar-AE-u-nu-arab");
  });
  it("writes each fixed style with its marks", () => {
    assert.equal(numberExample("comma-dot", "ar"), "1,234.56");
    assert.equal(numberExample("dot-comma", "en"), "1.234,56");
    assert.equal(numberExample("space-comma", "en").replace(/\s/g, " "), "1 234,56");
  });
  it("keeps the Digits choice under a fixed style", () => {
    assert.equal(numberLocaleFor("comma-dot", "ar-u-nu-arab"), "en-US-u-nu-arab");
  });
  it("exports a plain decimal point", () => {
    assert.equal(plainNumber(1234.56), "1234.56");
  });
});
