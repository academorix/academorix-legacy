import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canSend,
  columnsOf,
  DEFAULT_NEXT_TO_ENGLISH,
  isBeta,
  isChanged,
  isUnread,
  languagesOf,
  MAX_NEXT_TO_ENGLISH,
  rangeOf,
  sameLimit,
  shownFrom,
  shownParam,
  toggleShown,
  type WordRow,
  type WordsDraft,
} from "../words-view.function.ts";
import { eachLocale } from "../words-text.function.ts";

/** Words in every language: `en` and `ar` as given, the rest empty. */
const words = (en: string, ar: string, ru: string) =>
  eachLocale((l) => (l === "en" ? en : l === "ar" ? ar : l === "ru" ? ru : ""));

const row = (over: Partial<WordRow> = {}): WordRow => ({
  key: "content.bookTrial",
  kind: "button",
  group: "button",
  text: words("Book a free trial", "احجز", "Записаться"),
  live: words("Book a free trial", "احجز", "Записаться"),
  limits: eachLocale((l) => (l === "ru" ? 50 : 40)),
  missing: [],
  usedIn: [],
  overrides: 0,
  edited: false,
  ...over,
});

test("pages are twelve to a page, clamped, with the 1-to-12 range and the offset to ask for", () => {
  const p1 = rangeOf(30, 1);
  assert.deepEqual([p1.from, p1.to, p1.pages, p1.offset], [1, 12, 3, 0]);
  const p3 = rangeOf(30, 9);
  assert.deepEqual([p3.page, p3.from, p3.to, p3.offset], [3, 25, 30, 24]);
  const none = rangeOf(0, 1);
  assert.deepEqual([none.from, none.to, none.pages, none.offset], [0, 0, 1, 0]);
});

test("a phrase is changed when any language differs from live", () => {
  assert.equal(isChanged(row()), false);
  assert.equal(isChanged(row({ text: words("Book a free trial", "x", "Записаться") })), true);
});

const draft = (over: Partial<WordsDraft> = {}): WordsDraft => ({
  version: 15,
  status: "open",
  changes: 3,
  sentBy: null,
  sentAt: null,
  note: null,
  decidedBy: null,
  decidedAt: null,
  reason: null,
  sentByYou: false,
  canApprove: false,
  approverId: null,
  approverName: null,
  ...over,
});

test("a draft can be sent only with changes, nobody deciding, and no phrase in error", () => {
  assert.equal(canSend(draft(), false), true);
  assert.equal(canSend(draft(), true), false);
  assert.equal(canSend(draft({ changes: 0 }), false), false);
  assert.equal(canSend(draft({ status: "waiting" }), false), false);
  assert.equal(canSend(draft({ status: "rejected" }), false), true);
  assert.equal(canSend(null, false), false);
});

test("equal limits are named once", () => {
  assert.equal(sameLimit(eachLocale(() => 40)), true);
  assert.equal(sameLimit(eachLocale((l) => (l === "ru" ? 50 : 40))), false);
});

test("the editor shows English and up to two languages beside it, from the address", () => {
  assert.deepEqual(shownFrom(null), ["ar", "ru"]);
  assert.deepEqual(shownFrom("hi,ur"), ["hi", "ur"]);
  // English is always there, a code twice or unknown is dropped, and two is the most.
  assert.deepEqual(shownFrom("en,hi,hi,xx,ur,fa"), ["hi", "ur"]);
  assert.deepEqual(shownFrom(""), []);
  assert.deepEqual(columnsOf(["hi", "ur"]), ["en", "hi", "ur"]);
  assert.deepEqual(columnsOf([]), ["en"]);
  assert.equal(MAX_NEXT_TO_ENGLISH, 2);
});

test("a language is added until the columns are full, then only taken away", () => {
  assert.deepEqual(toggleShown(["ar"], "hi"), ["ar", "hi"]);
  assert.deepEqual(toggleShown(["ar", "hi"], "ur"), ["ar", "hi"]);
  assert.deepEqual(toggleShown(["ar", "hi"], "ar"), ["hi"]);
  assert.deepEqual(toggleShown(["ar"], "en"), ["ar"]);
});

test("the default columns are left out of the address", () => {
  assert.equal(shownParam([...DEFAULT_NEXT_TO_ENGLISH]), null);
  assert.equal(shownParam(["hi", "ur"]), "hi,ur");
  assert.equal(shownParam([]), "");
});

test("a language is Beta until a native reader has read it; a shipped one never is", () => {
  const read = {
    readerName: "A",
    readOn: "2026-11-20",
    recordedBy: "B",
    recordedAt: "2026-11-20T10:00:00Z",
  };
  assert.equal(isBeta(true, null), true);
  assert.equal(isBeta(true, read), false);
  assert.equal(isBeta(false, null), false);
});

test("a text is 'translated, not yet read' when it has words in a Beta language", () => {
  assert.equal(isUnread("नमस्ते", true), true);
  assert.equal(isUnread("   ", true), false);
  assert.equal(isUnread("Hello", false), false);
});

test("a request that asks one operator names them; any other operator is the default", () => {
  assert.equal(draft().approverName, null);
  assert.equal(
    draft({ status: "waiting", approverId: "usr_1", approverName: "Omar Saleh" }).approverName,
    "Omar Saleh",
  );
});

test("the Languages panel has all fifteen in order, with what each lacks and who read it", () => {
  const read = {
    readerName: "Priya Nair",
    readOn: "2026-11-20",
    recordedBy: "Omar",
    recordedAt: "2026-11-20T10:00:00Z",
  };
  const rows = languagesOf({ hi: 12, ur: 3 }, { hi: read });
  assert.equal(rows.length, 15);
  assert.deepEqual(
    rows.slice(0, 4).map((r) => [r.locale, r.missing, r.read?.readerName ?? null]),
    [
      ["en", 0, null],
      ["ar", 0, null],
      ["hi", 12, "Priya Nair"],
      ["ur", 3, null],
    ],
  );
});
