import assert from "node:assert/strict";
import { test } from "node:test";

import {
  asksOf,
  changeCount,
  changeOf,
  STEP_UP_ALWAYS,
  toggled,
  valueOf,
  weakens,
} from "../step-up-policy.ts";

const OPTIONS = [
  { id: "academyNote", i18n: "setting.option.stepUpAction.academyNote" },
  { id: "ownerEmail", i18n: "setting.option.stepUpAction.ownerEmail" },
  { id: "deadLetterRetry", i18n: "setting.option.stepUpAction.deadLetterRetry" },
];

test("the stored list reads as the offered options that ask", () => {
  assert.deepEqual([...asksOf([], OPTIONS)], []);
  assert.deepEqual(
    [...asksOf(["deadLetterRetry", "academyNote"], OPTIONS)],
    ["academyNote", "deadLetterRetry"],
  );
  // An id the definition no longer offers is not shown as asking.
  assert.deepEqual([...asksOf(["gone", "ownerEmail"], OPTIONS)], ["ownerEmail"]);
});

test("a value that is not a list reads as every option asking, as the server reads it", () => {
  assert.equal(asksOf(undefined, OPTIONS).size, OPTIONS.length);
  assert.equal(asksOf("academyNote", OPTIONS).size, OPTIONS.length);
});

test("switching an option builds a new draft and leaves the old one alone", () => {
  const saved = new Set(["academyNote"]);
  const on = toggled(saved, "ownerEmail", true);
  const off = toggled(on, "academyNote", false);
  assert.deepEqual([...saved], ["academyNote"]);
  assert.deepEqual([...off], ["ownerEmail"]);
});

test("the change lists what will ask and what will no longer ask, in the options' order", () => {
  const saved = new Set(["academyNote", "deadLetterRetry"]);
  const draft = new Set(["ownerEmail", "deadLetterRetry"]);
  const c = changeOf(saved, draft, OPTIONS);
  assert.deepEqual(c, { added: ["ownerEmail"], removed: ["academyNote"] });
  assert.equal(changeCount(c), 2);
  assert.equal(weakens(c), true);
  assert.equal(weakens(changeOf(saved, new Set([...saved, "ownerEmail"]), OPTIONS)), false);
  assert.equal(changeCount(changeOf(saved, new Set(saved), OPTIONS)), 0);
});

test("the saved value is the draft in the options' order", () => {
  assert.deepEqual(valueOf(new Set(["deadLetterRetry", "academyNote"]), OPTIONS), [
    "academyNote",
    "deadLetterRetry",
  ]);
  assert.deepEqual(valueOf(new Set(), OPTIONS), []);
});

test("the always-asking lines each name a roster capability, once", () => {
  const ids = STEP_UP_ALWAYS.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const a of STEP_UP_ALWAYS) assert.ok(a.capability.length > 0, a.id);
  for (const o of OPTIONS) assert.ok(!ids.includes(o.id), o.id);
});
