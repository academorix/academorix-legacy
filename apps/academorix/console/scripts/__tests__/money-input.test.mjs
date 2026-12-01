/** A typed price as integer minor units by the currency's exponent, never through a float. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { minorToInput, parseMinor } from "../../src/functions/money-input.function.ts";

test("two-decimal currencies: AED 12.50 is 1250 minor units", () => {
  assert.equal(parseMinor("12.50", "AED"), 1250);
  assert.equal(parseMinor("12", "AED"), 1200);
  assert.equal(parseMinor("12,5", "AED"), 1250);
  assert.equal(parseMinor("0.07", "USD"), 7);
  assert.equal(minorToInput(1250, "AED"), "12.50");
  assert.equal(minorToInput(7, "AED"), "0.07");
});

test("three-decimal currencies keep their third digit (a KWD price is not saved 10 times too small)", () => {
  assert.equal(parseMinor("1.250", "KWD"), 1250);
  assert.equal(parseMinor("2", "BHD"), 2000);
  assert.equal(parseMinor("1.2345", "KWD"), null);
  assert.equal(minorToInput(1250, "KWD"), "1.250");
  assert.equal(minorToInput(5, "OMR"), "0.005");
});

test("no float rounding: 1.15 and 0.29 are exact", () => {
  assert.equal(parseMinor("1.15", "AED"), 115);
  assert.equal(parseMinor("0.29", "AED"), 29);
  assert.equal(parseMinor("19.99", "AED"), 1999);
});

test("Arabic-Indic digits and the Arabic decimal mark are read as typed; anything else is refused", () => {
  assert.equal(parseMinor("١٢٫٥٠", "AED"), 1250);
  assert.equal(parseMinor("۱۲.۵", "AED"), 1250);
  for (const bad of ["", "abc", "1.2.3", "-5", "1e3", "12.505", "99999999999999"])
    assert.equal(parseMinor(bad, "AED"), null, bad);
});

test("the round trip keeps every amount", () => {
  for (const [minor, cur] of [
    [1, "AED"],
    [99999, "AED"],
    [123456, "KWD"],
    [10_000_000, "AED"],
  ])
    assert.equal(parseMinor(minorToInput(minor, cur), cur), minor);
});
