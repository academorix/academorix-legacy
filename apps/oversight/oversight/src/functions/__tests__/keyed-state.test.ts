import assert from "node:assert/strict";
import { test } from "node:test";

import { keyedValue, type Keyed } from "../keyed-state.function.ts";

const empty = () => new Map<string, string>();

test("the held value stays while the key is the same, and is the very same object", () => {
  const held: Keyed<string, Map<string, string>> = { key: "open", value: empty() };
  held.value.set("a", "row");
  const again = keyedValue(held, "open", empty);
  assert.equal(again, held);
  assert.deepEqual([...again.value], [["a", "row"]]);
});

test("a new key starts again from the initial value, and the old value is left alone", () => {
  const held: Keyed<string, Map<string, string>> = { key: "open", value: empty() };
  held.value.set("a", "row");
  const next = keyedValue(held, "closed", empty);
  assert.notEqual(next, held);
  assert.equal(next.key, "closed");
  assert.equal(next.value.size, 0);
  assert.equal(held.value.size, 1);
});

test("keys are compared as values (Object.is), so null and a word differ and NaN equals itself", () => {
  const held: Keyed<string | null, number> = { key: null, value: 3 };
  assert.equal(
    keyedValue(held, null, () => 0),
    held,
  );
  assert.equal(keyedValue(held, "x", () => 0).value, 0);
  const nan: Keyed<number, number> = { key: Number.NaN, value: 5 };
  assert.equal(
    keyedValue(nan, Number.NaN, () => 0),
    nan,
  );
});
