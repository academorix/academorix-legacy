#!/usr/bin/env node
/* UX F2: a notice strip is the Notice primitive, never a hand-made tinted box. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { findNoticeStrips } from "../check-notices.mjs";

test("a tinted warning paragraph is flagged", () => {
  const src = `<p className="type-small rounded-md bg-warning-soft px-3 py-2 text-warning-soft-foreground">x</p>`;
  assert.equal(findNoticeStrips(src).length, 1);
});

test("a neutral info paragraph is flagged", () => {
  const src = `<p className="type-small rounded-md bg-surface-secondary px-3 py-2">x</p>`;
  assert.equal(findNoticeStrips(src).length, 1);
});

test("a full-bleed tinted banner is flagged", () => {
  const src = `<section className="border-b border-danger/40 bg-danger-soft px-3 py-2">x</section>`;
  assert.equal(findNoticeStrips(src).length, 1);
});

test("the Notice primitive, chips, cards and avatars pass", () => {
  const src = [
    `<Notice kind="warning">x</Notice>`,
    `<span className="rounded-full bg-accent-soft px-2.5 py-0.5">x</span>`,
    `<div className="rounded-md bg-surface-secondary p-3 text-sm">card</div>`,
    `<span className="grid size-9 place-items-center rounded-lg bg-success-soft">i</span>`,
    `<button className="rounded-lg bg-surface-secondary p-3 hover:bg-surface">x</button>`,
  ].join("\n");
  assert.deepEqual(findNoticeStrips(src), []);
});

test("a message bubble (SMS preview) is not a notice", () => {
  const src = `<p className="max-w-[300px] rounded-2xl rounded-es-sm bg-surface-secondary px-3 py-2 type-small whitespace-pre-line">x</p>`;
  assert.equal(findNoticeStrips(src).length, 0);
});
