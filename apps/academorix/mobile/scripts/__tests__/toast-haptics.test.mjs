import { describe, expect, it } from "vitest";

import { findSilentToasts, silentToastLines } from "../toast-haptics.mjs";

const HAPTIC = "void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);";

describe("silentToastLines", () => {
  it("flags a success or danger toast with no haptic before it", () => {
    expect(silentToastLines('toast.show({ variant: "danger", label: x });')).toEqual([1]);
    expect(silentToastLines('a\ntoast.show({\n  variant: "success",\n  label: x,\n});')).toEqual([
      2,
    ]);
  });

  it("accepts a haptic just before, and ignores other variants", () => {
    expect(silentToastLines(`${HAPTIC}\ntoast.show({ variant: "danger", label: x });`)).toEqual([]);
    expect(silentToastLines('toast.show({ variant: "warning", label: x });')).toEqual([]);
    expect(silentToastLines("toast.show({ label: x });")).toEqual([]);
  });

  it("accepts a file-local helper that fires the haptic", () => {
    const src = [
      "const success = () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);",
      "success();",
      'toast.show({ variant: "success", label: x });',
    ].join("\n");
    expect(silentToastLines(src)).toEqual([]);
  });

  it("does not let the onSuccess haptic cover the onError toast", () => {
    const src = [
      "onSuccess: () => {",
      `  ${HAPTIC}`,
      '  toast.show({ variant: "success", label: a });',
      "},",
      'onError: () => toast.show({ variant: "danger", label: b }),',
    ].join("\n");
    expect(silentToastLines(src)).toEqual([5]);
  });

  it("does not reach further back than its window", () => {
    const src = [HAPTIC, ...Array(9).fill("x;"), 'toast.show({ variant: "danger" });'].join("\n");
    expect(silentToastLines(src)).toEqual([11]);
  });
});

describe("findSilentToasts", () => {
  it("reports path:line for tsx files only, skipping tests", () => {
    const files = {
      "app/a.tsx": 'toast.show({ variant: "danger", label: x });',
      "app/b.tsx": `${HAPTIC}\ntoast.show({ variant: "danger", label: x });`,
      "app/a.test.tsx": 'toast.show({ variant: "danger", label: x });',
      "lib/c.ts": 'toast.show({ variant: "danger", label: x });',
    };
    expect(findSilentToasts(files)).toEqual(["app/a.tsx:1"]);
  });
});
