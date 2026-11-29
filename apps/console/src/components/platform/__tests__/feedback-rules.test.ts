import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DEFAULT_FEEDBACK_TIMES,
  KEEP_LONGER_KEY,
  TOAST_MS,
  configureFeedbackTimes,
  feedbackTimes,
  feedbackTimesFrom,
  toastMsKey,
  toastTimeout,
  type ToastKind,
} from "../feedback-rules";

/* Toast times (ACA-1710, ui.md 5g.8): the defaults, Ops' platform values, and "keep longer". */

const entry = (key: string, value: unknown) => ({ key, value });

describe("toast time", () => {
  it("holds the defaults without settings: 4 s, 4 s, 6 s, 8 s with an action, danger stays", () => {
    const t = feedbackTimesFrom(undefined);
    assert.deepEqual(t, DEFAULT_FEEDBACK_TIMES);
    assert.equal(toastTimeout("success", {}, t), 4000);
    assert.equal(toastTimeout("info", {}, t), 4000);
    assert.equal(toastTimeout("warning", {}, t), 6000);
    assert.equal(toastTimeout("info", { hasAction: true }, t), 8000);
    assert.equal(toastTimeout("danger", {}, t), 0);
    assert.equal(toastTimeout("danger", { hasAction: true }, t), 0);
  });

  it("takes a platform override from the effective set", () => {
    const t = feedbackTimesFrom([
      entry(toastMsKey("success"), 3000),
      entry(toastMsKey("info"), 5000),
      entry(toastMsKey("warning"), 9000),
      entry(toastMsKey("withAction"), 12000),
    ]);
    assert.equal(toastTimeout("success", {}, t), 3000);
    assert.equal(toastTimeout("info", {}, t), 5000);
    assert.equal(toastTimeout("warning", {}, t), 9000);
    assert.equal(toastTimeout("warning", { hasAction: true }, t), 12000);
    assert.equal(toastTimeout("danger", {}, t), 0, "danger is never a setting");
  });

  it("keeps the default for a missing, out-of-bounds or malformed value", () => {
    const t = feedbackTimesFrom([
      entry(toastMsKey("success"), 500),
      entry(toastMsKey("info"), 60000),
      entry(toastMsKey("warning"), "7000"),
      entry(toastMsKey("withAction"), 4500.5),
    ]);
    assert.deepEqual(t.ms, TOAST_MS);
  });

  it("keep longer doubles every timed toast and never shortens one", () => {
    const base = feedbackTimesFrom([entry(toastMsKey("success"), 2000)]);
    const longer = feedbackTimesFrom([
      entry(toastMsKey("success"), 2000),
      entry(KEEP_LONGER_KEY, true),
    ]);
    assert.equal(longer.keepLonger, true);
    const cases: [ToastKind, { timeout?: number; hasAction?: boolean }][] = [
      ["success", {}],
      ["info", {}],
      ["warning", {}],
      ["info", { hasAction: true }],
      ["success", { timeout: 2500 }],
      ["danger", {}],
      ["info", { timeout: 0 }],
    ];
    for (const [kind, o] of cases) {
      const before = toastTimeout(kind, o, base);
      const after = toastTimeout(kind, o, longer);
      if (before === 0) assert.equal(after, 0, `${kind} still stays until closed`);
      else {
        assert.ok(after >= before, `${kind} is never shorter`);
        assert.equal(after, before * 2, `${kind} is doubled`);
      }
    }
  });

  it("keep longer is on only for a true value", () => {
    for (const v of [false, "true", 1, null])
      assert.equal(feedbackTimesFrom([entry(KEEP_LONGER_KEY, v)]).keepLonger, false);
  });

  it("notify reads the times configured for the signed-in member", () => {
    try {
      configureFeedbackTimes(
        feedbackTimesFrom([entry(toastMsKey("success"), 5000), entry(KEEP_LONGER_KEY, true)]),
      );
      assert.equal(feedbackTimes().ms.success, 5000);
      assert.equal(toastTimeout("success"), 10000);
    } finally {
      configureFeedbackTimes(DEFAULT_FEEDBACK_TIMES);
    }
    assert.equal(toastTimeout("success"), 4000);
  });
});
