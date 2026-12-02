import { describe, expect, it } from "vitest";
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
    expect(t).toEqual(DEFAULT_FEEDBACK_TIMES);
    expect(toastTimeout("success", {}, t)).toBe(4000);
    expect(toastTimeout("info", {}, t)).toBe(4000);
    expect(toastTimeout("warning", {}, t)).toBe(6000);
    expect(toastTimeout("info", { hasAction: true }, t)).toBe(8000);
    expect(toastTimeout("danger", {}, t)).toBe(0);
    expect(toastTimeout("danger", { hasAction: true }, t)).toBe(0);
  });

  it("takes a platform override from the effective set", () => {
    const t = feedbackTimesFrom([
      entry(toastMsKey("success"), 3000),
      entry(toastMsKey("info"), 5000),
      entry(toastMsKey("warning"), 9000),
      entry(toastMsKey("withAction"), 12000),
    ]);
    expect(toastTimeout("success", {}, t)).toBe(3000);
    expect(toastTimeout("info", {}, t)).toBe(5000);
    expect(toastTimeout("warning", {}, t)).toBe(9000);
    expect(toastTimeout("warning", { hasAction: true }, t)).toBe(12000);
    expect(toastTimeout("danger", {}, t)).toBe(0);
  });

  it("keeps the default for a missing, out-of-bounds or malformed value", () => {
    const t = feedbackTimesFrom([
      entry(toastMsKey("success"), 500),
      entry(toastMsKey("info"), 60000),
      entry(toastMsKey("warning"), "7000"),
      entry(toastMsKey("withAction"), 4500.5),
    ]);
    expect(t.ms).toEqual(TOAST_MS);
  });

  it("keep longer doubles every timed toast and never shortens one", () => {
    const base = feedbackTimesFrom([entry(toastMsKey("success"), 2000)]);
    const longer = feedbackTimesFrom([
      entry(toastMsKey("success"), 2000),
      entry(KEEP_LONGER_KEY, true),
    ]);
    expect(longer.keepLonger).toBe(true);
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
      // A toast that stays until closed (0) still stays; a timed one is exactly doubled.
      expect(after).toBe(before * 2);
      expect(after).toBeGreaterThanOrEqual(before);
    }
  });

  it("keep longer is on only for a true value", () => {
    for (const v of [false, "true", 1, null])
      expect(feedbackTimesFrom([entry(KEEP_LONGER_KEY, v)]).keepLonger).toBe(false);
  });

  it("notify reads the times configured for the signed-in member", () => {
    try {
      configureFeedbackTimes(
        feedbackTimesFrom([entry(toastMsKey("success"), 5000), entry(KEEP_LONGER_KEY, true)]),
      );
      expect(feedbackTimes().ms.success).toBe(5000);
      expect(toastTimeout("success")).toBe(10000);
    } finally {
      configureFeedbackTimes(DEFAULT_FEEDBACK_TIMES);
    }
    expect(toastTimeout("success")).toBe(4000);
  });
});
