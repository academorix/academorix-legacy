import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CORE_LOCALES,
  cutOff,
  diffWords,
  eachLocale,
  isCoreLocale,
  isWordLocale,
  lengthOf,
  pluralFormOf,
  WORD_LOCALES,
} from "../words-text.function.ts";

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

test("the fifteen languages, English first, each once", () => {
  assert.equal(WORD_LOCALES.length, 15);
  assert.equal(WORD_LOCALES[0], "en");
  assert.equal(new Set(WORD_LOCALES).size, 15);
  assert.equal(isWordLocale("zh-Hans"), true);
  assert.equal(isWordLocale("pt-BR"), true);
  assert.equal(isWordLocale("zh"), false);
  assert.equal(Object.keys(eachLocale(() => 1)).length, 15);
});

test("English, Arabic and Russian are the languages a publish needs complete", () => {
  assert.deepEqual([...CORE_LOCALES], ["en", "ar", "ru"]);
  assert.equal(isCoreLocale("ru"), true);
  assert.equal(isCoreLocale("hi"), false);
});

test("the plural form a key stands for", () => {
  assert.equal(pluralFormOf("org.title.few"), "few");
  assert.equal(pluralFormOf("live.groupsMany"), "many");
  assert.equal(pluralFormOf("content.bookTrial"), null);
});
