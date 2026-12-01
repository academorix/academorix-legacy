// Academorix file contract:
// Purpose: pins which Assistant answer rows carry a match-video time the answer can turn into a jump.
// Boundary: pure functions only.
// Runtime: node --test
// Governing contract: apps/academorix/help/src/internal/adr/0041-video-analysis-pipeline.md

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AssistantBlock, AssistantBlockItem } from "@academorix/api";

import {
  atClock,
  blocksHaveVideoTimes,
  rowCanJump,
  rowVideoTimes,
  textHasVideoTimes,
} from "../video-times.ts";

const item = (over: Partial<AssistantBlockItem>): AssistantBlockItem =>
  ({ kind: "match", id: "", label: "", ...over }) as AssistantBlockItem;

describe("video times in answers", () => {
  it("text with a clock or a range has a time; plain words and dates do not", () => {
    assert.equal(textHasVideoTimes("Shot at 12:40"), true);
    assert.equal(textHasVideoTimes("Clip 12:40–12:50"), true);
    assert.equal(textHasVideoTimes("Nothing here"), false);
    assert.equal(textHasVideoTimes("7 Nov 2026"), false);
    assert.equal(textHasVideoTimes(null), false);
  });
  it("an `at` that is only a clock is a video time; a date is not", () => {
    assert.equal(atClock("12:40")?.fromMs, 760_000);
    assert.equal(atClock("1:02:03")?.fromMs, 3_723_000);
    assert.equal(atClock("2026-11-07T10:00:00Z"), null);
    assert.equal(atClock("12:40 pm"), null);
    assert.equal(atClock(undefined), null);
  });
  it("a row linked to a record, or a source chip, never jumps", () => {
    assert.equal(rowCanJump(item({ id: "" })), true);
    assert.equal(rowCanJump(item({ id: "vme_1" })), false);
    assert.equal(rowCanJump(item({ kind: "tool" as never })), false);
    assert.equal(rowCanJump(item({ kind: "web" as never })), false);
  });
  it("which parts of a row carry a time", () => {
    const r = rowVideoTimes(item({ label: "Shot at 12:40", sub: "#7", at: "18:05" }));
    assert.deepEqual([r.label, r.sub, r.at?.fromMs], [true, false, 1_085_000]);
    assert.deepEqual(rowVideoTimes(item({ id: "vme_1", label: "Shot at 12:40" })), {
      label: false,
      sub: false,
      at: null,
    });
  });
  it("blocks promise a jump only in record lists (a timeline shows its times as text)", () => {
    const list = (items: AssistantBlockItem[], kind = "record_list"): AssistantBlock =>
      ({ kind, items }) as AssistantBlock;
    assert.equal(blocksHaveVideoTimes([list([item({ label: "Shot 12:40" })])]), true);
    assert.equal(blocksHaveVideoTimes([list([item({ label: "Shot 12:40" })], "kpi")]), false);
    assert.equal(blocksHaveVideoTimes([list([item({ label: "Shot 12:40" })], "timeline")]), false);
    assert.equal(blocksHaveVideoTimes([list([item({ label: "No time" })])]), false);
    assert.equal(blocksHaveVideoTimes(undefined), false);
  });
});
