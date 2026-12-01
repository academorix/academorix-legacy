import { RETENTION_WINDOWS } from "@academorix/domain";
import { describe, expect, it, vi } from "vitest";

import { retentionWindowReader } from "../retention-window";

const noop = () => {};

describe("retentionWindowReader", () => {
  it("reads the stored number once and caches it", async () => {
    const read = vi.fn(async () => ({ "retention.stories.days": 45 }));
    const days = retentionWindowReader(read, noop);
    expect(await days("retention.stories.days")).toBe(45);
    expect(await days("retention.ocr.fieldDays")).toBe(
      RETENTION_WINDOWS["retention.ocr.fieldDays"].default,
    );
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("a number outside the bounds is the default", async () => {
    const days = retentionWindowReader(async () => ({ "retention.stories.days": 1000 }), noop);
    expect(await days("retention.stories.days")).toBe(90);
  });

  it("an AI working-copy value stored above the DPIA C7 cap reads as 90 (ACA-2709)", async () => {
    const days = retentionWindowReader(async () => ({ "retention.ai.workingCopyDays": 365 }), noop);
    expect(await days("retention.ai.workingCopyDays")).toBe(90);
    const shorter = retentionWindowReader(
      async () => ({ "retention.ai.workingCopyDays": 30 }),
      noop,
    );
    expect(await shorter("retention.ai.workingCopyDays")).toBe(30);
  });

  it("an unanswered read is the default, then the last good value", async () => {
    let fail = true;
    const days = retentionWindowReader(async () => {
      if (fail) throw new Error("down");
      return { "retention.stories.days": 45 };
    }, noop);
    expect(await days("retention.stories.days")).toBe(90);
    fail = false;
    const later = retentionWindowReader(async () => ({ "retention.stories.days": 45 }), noop);
    expect(await later("retention.stories.days")).toBe(45);
  });

  it("the test seam pins values", async () => {
    const read = vi.fn(async () => ({}));
    const days = retentionWindowReader(read, noop);
    days.setForTest({ "retention.stories.days": 7 });
    expect(await days("retention.stories.days")).toBe(7);
    expect(await days("retention.ocr.fieldDays")).toBe(30);
    expect(read).not.toHaveBeenCalled();
  });
});
