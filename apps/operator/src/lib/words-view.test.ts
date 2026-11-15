import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canSend,
  isChanged,
  rangeOf,
  sameLimit,
  type WordRow,
  type WordsDraft,
} from "./words-view.ts";

const row = (over: Partial<WordRow> = {}): WordRow => ({
  key: "content.bookTrial",
  kind: "button",
  group: "button",
  text: { en: "Book a free trial", ar: "احجز", ru: "Записаться" },
  live: { en: "Book a free trial", ar: "احجز", ru: "Записаться" },
  limits: { en: 40, ar: 40, ru: 50 },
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
  assert.equal(
    isChanged(row({ text: { en: "Book a free trial", ar: "x", ru: "Записаться" } })),
    true,
  );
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
  assert.equal(sameLimit({ en: 40, ar: 40, ru: 40 }), true);
  assert.equal(sameLimit({ en: 40, ar: 40, ru: 50 }), false);
});

test("a request that asks one operator names them; any other operator is the default", () => {
  assert.equal(draft().approverName, null);
  assert.equal(
    draft({ status: "waiting", approverId: "usr_1", approverName: "Omar Saleh" }).approverName,
    "Omar Saleh",
  );
});
