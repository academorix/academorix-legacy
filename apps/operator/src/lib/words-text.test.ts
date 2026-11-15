import assert from "node:assert/strict";
import { test } from "node:test";

import { cutOff, diffWords, lengthOf } from "./words-text.ts";

test("length counts characters, trimmed", () => {
  assert.equal(lengthOf("Book your free trial"), 20);
  assert.equal(lengthOf("  a😀b "), 3);
});

test("a text over the limit is cut with an ellipsis; one within it is left alone", () => {
  assert.equal(cutOff("Book a free trial", 28), "Book a free trial");
  const cut = cutOff("Book your free trial session today", 28);
  assert.ok(cut.endsWith("…"));
  assert.ok(lengthOf(cut) <= 28);
});

test("the diff marks only the words that changed, per side", () => {
  const live = diffWords("Book a free trial", "Book your free trial", "live");
  assert.deepEqual(live, [
    { kind: "same", text: "Book " },
    { kind: "removed", text: "a" },
    { kind: "same", text: " free trial" },
  ]);
  const draft = diffWords("Book a free trial", "Book your free trial", "draft");
  assert.deepEqual(draft, [
    { kind: "same", text: "Book " },
    { kind: "added", text: "your" },
    { kind: "same", text: " free trial" },
  ]);
  const ru = diffWords("Записаться на пробное", "Записаться на пробное занятие", "draft");
  assert.deepEqual(ru.at(-1), { kind: "added", text: "занятие" });
  assert.deepEqual(
    diffWords("same", "same", "draft").map((p) => p.kind),
    ["same"],
  );
  assert.deepEqual(diffWords("", "new words", "draft"), [{ kind: "added", text: "new words" }]);
});
