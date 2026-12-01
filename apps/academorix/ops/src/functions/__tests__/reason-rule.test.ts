import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_REASON_RULE,
  REASON_MAX_KEY,
  REASON_MIN_KEY,
  reasonOkFor,
  reasonRuleFrom,
} from "../reason-rule.function.ts";

const entries = (min: unknown, max: unknown) => [
  { key: REASON_MIN_KEY, value: min },
  { key: REASON_MAX_KEY, value: max },
];

test("nothing set, or nothing read yet, is 10 to 500", () => {
  assert.deepEqual(reasonRuleFrom(undefined), DEFAULT_REASON_RULE);
  assert.deepEqual(reasonRuleFrom([]), { min: 10, max: 500 });
});

test("a platform value inside its bounds is used", () => {
  assert.deepEqual(reasonRuleFrom(entries(25, 800)), { min: 25, max: 800 });
  assert.deepEqual(reasonRuleFrom(entries(100, 2000)), { min: 100, max: 2000 });
  assert.deepEqual(reasonRuleFrom(entries(10, 100)), { min: 10, max: 100 });
});

test("a value outside its bounds, not an integer or not a number is the default for that value", () => {
  // The minimum can only be raised (10..100), the maximum is 100..2000.
  assert.deepEqual(reasonRuleFrom(entries(5, 500)), { min: 10, max: 500 });
  assert.deepEqual(reasonRuleFrom(entries(101, 500)), { min: 10, max: 500 });
  assert.deepEqual(reasonRuleFrom(entries(20, 99)), { min: 20, max: 500 });
  assert.deepEqual(reasonRuleFrom(entries(20, 2001)), { min: 20, max: 500 });
  assert.deepEqual(reasonRuleFrom(entries(12.5, "800")), { min: 10, max: 500 });
  assert.deepEqual(reasonRuleFrom(entries(null, undefined)), DEFAULT_REASON_RULE);
});

test("a reason is checked trimmed against the rule", () => {
  const rule = { min: 20, max: 40 };
  assert.equal(reasonOkFor(rule, "x".repeat(19)), false);
  assert.equal(reasonOkFor(rule, `  ${"x".repeat(19)}  `), false);
  assert.equal(reasonOkFor(rule, "x".repeat(20)), true);
  assert.equal(reasonOkFor(rule, "x".repeat(40)), true);
  assert.equal(reasonOkFor(rule, "x".repeat(41)), false);
  assert.equal(reasonOkFor(DEFAULT_REASON_RULE, "x".repeat(10)), true);
});
