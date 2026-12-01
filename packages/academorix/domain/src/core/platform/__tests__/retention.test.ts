import { describe, expect, it } from "vitest";

import {
  isRetentionWindowKey,
  RETENTION_WINDOWS,
  RETENTION_WINDOW_KEYS,
  retentionDays,
  retentionWindowProblem,
} from "../retention";

describe("retention windows", () => {
  it("every default sits inside its own bounds, and the bounds are whole days", () => {
    for (const k of RETENTION_WINDOW_KEYS) {
      const w = RETENTION_WINDOWS[k];
      expect(
        Number.isInteger(w.min) && Number.isInteger(w.max) && Number.isInteger(w.default),
      ).toBe(true);
      expect(w.min).toBeGreaterThanOrEqual(1);
      expect(w.default).toBeGreaterThanOrEqual(w.min);
      expect(w.default).toBeLessThanOrEqual(w.max);
    }
  });

  it("keeps today's numbers as the defaults", () => {
    expect(RETENTION_WINDOWS["retention.account.deletionGraceDays"].default).toBe(30);
    expect(RETENTION_WINDOWS["retention.academy.erasureGraceDays"].default).toBe(30);
    expect(RETENTION_WINDOWS["retention.ai.workingCopyDays"].default).toBe(90);
    expect(RETENTION_WINDOWS["retention.connectors.purgeDays"].default).toBe(30);
    expect(RETENTION_WINDOWS["retention.stories.days"].default).toBe(90);
  });

  it("pins account erasure to the 30 days Legal v2.2 promises (ACA-2557)", () => {
    const k = "retention.account.deletionGraceDays";
    expect(RETENTION_WINDOWS[k]).toEqual({ default: 30, min: 30, max: 30 });
    // A stored number outside the pin (an old setting of 60, a typo of 3) erases at 30 all the same.
    for (const stored of [60, 90, 3, 29, 31]) expect(retentionDays(k, stored)).toBe(30);
    expect(retentionWindowProblem(k, 60)).toBe("Choose a whole number of days from 30 to 30");
    expect(retentionWindowProblem(k, 30)).toBeNull();
  });

  it("uses a stored number inside the bounds and the default for anything else", () => {
    const k = "retention.ai.workingCopyDays";
    expect(retentionDays(k, 60)).toBe(60);
    expect(retentionDays(k, "45")).toBe(45);
    for (const bad of [undefined, null, "", "x", 1.5, 6, 91, 366, -1, NaN, {}, true])
      expect(retentionDays(k, bad)).toBe(90);
  });

  it("caps the AI working copies at 90 days, per DPIA C7 (ACA-2709)", () => {
    const k = "retention.ai.workingCopyDays";
    expect(RETENTION_WINDOWS[k].max).toBe(90);
    expect(RETENTION_WINDOWS[k].default).toBeLessThanOrEqual(RETENTION_WINDOWS[k].max);
    // The settings validator refuses anything longer, so an operator cannot set it.
    expect(retentionWindowProblem(k, 90)).toBeNull();
    expect(retentionWindowProblem(k, 7)).toBeNull();
    for (const longer of [91, 120, 180, 365])
      expect(retentionWindowProblem(k, longer)).toBe("Choose a whole number of days from 7 to 90");
    // A value stored before the cap never stretches a purge past 90 days.
    for (const stored of [91, 180, 365, "365"]) expect(retentionDays(k, stored)).toBe(90);
  });

  it("the validator words the bounds", () => {
    const k = "retention.ocr.fieldDays";
    expect(retentionWindowProblem(k, 30)).toBeNull();
    expect(retentionWindowProblem(k, 0)).toBe("Choose a whole number of days from 1 to 90");
    expect(retentionWindowProblem(k, 2.5)).not.toBeNull();
  });

  it("knows its keys and nothing else", () => {
    expect(isRetentionWindowKey("retention.ocr.fieldDays")).toBe(true);
    expect(isRetentionWindowKey("retention.video.rawDays")).toBe(false);
    for (const k of ["retention.financial.years", "constructor", "__proto__", null, 3])
      expect(isRetentionWindowKey(k)).toBe(false);
  });
});
