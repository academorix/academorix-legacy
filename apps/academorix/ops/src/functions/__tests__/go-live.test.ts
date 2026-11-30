import assert from "node:assert/strict";
import { test } from "node:test";

import { liveNoticeKey, REASON_MAX, REASON_MIN, reasonOk } from "../go-live.function.ts";

test("a reason is 10 to 500 characters after trimming", () => {
  assert.equal(reasonOk(""), false);
  assert.equal(reasonOk("x".repeat(REASON_MIN - 1)), false);
  assert.equal(reasonOk(`   ${"x".repeat(REASON_MIN - 1)}   `), false);
  assert.equal(reasonOk("x".repeat(REASON_MIN)), true);
  assert.equal(reasonOk("x".repeat(REASON_MAX)), true);
  assert.equal(reasonOk("x".repeat(REASON_MAX + 1)), false);
});

test("the notice says whether this call made the academy live or it was live already", () => {
  const liveAt = "2026-11-11T08:00:00.000Z";
  assert.equal(liveNoticeKey({ liveAt, changed: true }), "ops.detail.live.marked");
  assert.equal(liveNoticeKey({ liveAt, changed: false }), "ops.detail.live.already");
});
