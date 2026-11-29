import assert from "node:assert/strict";
import { test } from "node:test";
import { arrivals, effectFor, normaliseCode, waveDelay } from "../code-field-model.ts";

test("folds Arabic-Indic digits to Latin and drops the rest", () => {
  assert.equal(normaliseCode("١٢٣-456٧", 6), "123456");
  assert.equal(normaliseCode("12 34 ab 56", 6), "123456");
  assert.equal(normaliseCode("1234567", 6), "123456");
  assert.equal(normaliseCode("۱۲۳ ۴۵۶", 6), "123456");
  assert.equal(normaliseCode("\u200f١٢٣\u200e456", 6), "123456");
});

test("a paste arrives 90 ms apart, a single digit does not", () => {
  assert.deepEqual(
    arrivals("", "123456").map((a) => a.delay),
    [0, 90, 180, 270, 360, 450],
  );
  assert.deepEqual(
    arrivals("12", "123456").map((a) => a.index),
    [2, 3, 4, 5],
  );
  assert.deepEqual(arrivals("12", "123"), []);
  assert.deepEqual(arrivals("123", "12"), []);
});

test("the wave and the shake play once per change", () => {
  assert.equal(effectFor("verifying", "valid"), "wave");
  assert.equal(effectFor("verifying", "invalid"), "shake");
  assert.equal(effectFor("invalid", "invalid"), null);
  assert.equal(effectFor("invalid", "idle"), null);
  assert.equal(waveDelay(3), 270);
});
