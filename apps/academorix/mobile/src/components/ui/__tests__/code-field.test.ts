import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { DIGIT_STAGGER_MS, KIT_MS, WAVE_STAGGER_MS } from "@/src/constants/motion-tokens.constant";

import {
  announcement,
  caretCell,
  cellClass,
  clampLength,
  CODE_DEFAULT,
  cleanDigits,
  displayDelays,
  filledCells,
  plan,
  shakeFrames,
  spokenDigits,
  waveDelays,
} from "../code-field-logic";

describe("clampLength", () => {
  it("keeps 4 to 8 and defaults to 6", () => {
    expect(clampLength(undefined)).toBe(CODE_DEFAULT);
    expect(clampLength(Number.NaN)).toBe(CODE_DEFAULT);
    expect(clampLength(2)).toBe(4);
    expect(clampLength(4)).toBe(4);
    expect(clampLength(6)).toBe(6);
    expect(clampLength(8)).toBe(8);
    expect(clampLength(12)).toBe(8);
    expect(clampLength(5.6)).toBe(6);
  });
});

describe("cleanDigits", () => {
  it("keeps Latin digits only, cut to the length", () => {
    expect(cleanDigits("12 34-56", 6)).toBe("123456");
    expect(cleanDigits("1234567890", 6)).toBe("123456");
    expect(cleanDigits("ab1c2", 6)).toBe("12");
  });

  it("turns Arabic-Indic and Persian digits into Latin ones", () => {
    expect(cleanDigits("١٢٣٤٥٦", 6)).toBe("123456");
    expect(cleanDigits("۱۲۳۴", 4)).toBe("1234");
  });

  it("clamps the length it cuts to", () => {
    expect(cleanDigits("123456789", 99)).toBe("12345678");
    expect(cleanDigits("123456", 1)).toBe("1234");
  });
});

describe("filledCells and caretCell", () => {
  it("marks the filled cells and puts the caret in the next empty one", () => {
    expect(filledCells("123", 6)).toEqual([true, true, true, false, false, false]);
    expect(caretCell("123", 6)).toBe(3);
    expect(caretCell("", 6)).toBe(0);
  });

  it("shows only the digits that have arrived", () => {
    expect(filledCells("123456", 6, 2)).toEqual([true, true, false, false, false, false]);
    expect(filledCells("12", 6, 5)).toEqual([true, true, false, false, false, false]);
  });

  it("has no caret once the code is whole", () => {
    expect(caretCell("123456", 6)).toBeNull();
    expect(filledCells("123456", 6).every(Boolean)).toBe(true);
  });

  it("always has as many cells as the clamped length", () => {
    expect(filledCells("", 2)).toHaveLength(4);
    expect(filledCells("", 20)).toHaveLength(8);
  });
});

describe("plan (how a new value reaches the cells)", () => {
  it("shows a typed digit, a delete and the first render at once", () => {
    expect(plan(2, 3, false)).toEqual({ startAt: 3, steps: [] });
    expect(plan(3, 2, false)).toEqual({ startAt: 2, steps: [] });
    expect(plan(3, 3, false)).toEqual({ startAt: 3, steps: [] });
    expect(plan(0, 0, false)).toEqual({ startAt: 0, steps: [] });
  });

  it("staggers a whole code that arrives at once, 90 ms apart", () => {
    const { startAt, steps } = plan(0, 6, false);
    expect(startAt).toBe(0);
    expect(steps.map((s) => s.count)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(steps.map((s) => s.delayMs)).toEqual(
      [0, 1, 2, 3, 4, 5].map((k) => k * DIGIT_STAGGER_MS),
    );
    expect(steps[1]!.delayMs - steps[0]!.delayMs).toBe(90);
  });

  it("staggers only the digits that are new when a code is pasted over some", () => {
    const { startAt, steps } = plan(2, 6, false);
    expect(startAt).toBe(2);
    expect(steps.map((s) => s.count)).toEqual([3, 4, 5, 6]);
    expect(steps[0]!.delayMs).toBe(0);
  });

  it("shows everything at once under reduced motion", () => {
    expect(plan(0, 6, true)).toEqual({ startAt: 6, steps: [] });
  });
});

describe("delays", () => {
  it("a shown code arrives 90 ms apart, a success wave 40 ms apart", () => {
    expect(displayDelays(4, false)).toEqual([0, 90, 180, 270]);
    expect(waveDelays(4, false)).toEqual([0, 40, 80, 120]);
    expect(DIGIT_STAGGER_MS).toBe(90);
    expect(WAVE_STAGGER_MS).toBe(40);
  });

  it("have no wait under reduced motion", () => {
    expect(displayDelays(6, true)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(waveDelays(6, true)).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe("shakeFrames", () => {
  it("takes KIT_MS.shake in all, within a few ms of rounding, and ends at rest", () => {
    const frames = shakeFrames(false);
    const total = frames.reduce((sum, f) => sum + f.ms, 0);
    expect(Math.abs(total - KIT_MS.shake)).toBeLessThanOrEqual(frames.length);
    expect(frames[frames.length - 1]!.to).toBe(0);
    expect(frames.some((f) => f.to > 0)).toBe(true);
    expect(frames.some((f) => f.to < 0)).toBe(true);
  });

  it("does not shake under reduced motion", () => {
    expect(shakeFrames(true)).toEqual([]);
  });
});

describe("announcement", () => {
  it("reads progress, then complete", () => {
    expect(announcement("idle", 2, 6)).toEqual({
      key: "mobile.kit.code.progress",
      values: { entered: 2, total: 6 },
    });
    expect(announcement("idle", 0, 6)).toEqual({
      key: "mobile.kit.code.progress",
      values: { entered: 0, total: 6 },
    });
    expect(announcement("idle", 6, 6)).toEqual({
      key: "mobile.kit.code.complete",
      values: { total: 6 },
    });
  });

  it("success is accepted and error is the wrong-code text, whatever was entered", () => {
    expect(announcement("success", 6, 6).key).toBe("mobile.kit.code.accepted");
    expect(announcement("error", 6, 6).key).toBe("mobile.kit.code.wrong");
  });

  it("clamps the total it reads", () => {
    expect(announcement("idle", 1, 12)).toEqual({
      key: "mobile.kit.code.progress",
      values: { entered: 1, total: 8 },
    });
  });
});

describe("small helpers", () => {
  it("reads a shown code digit by digit", () => {
    expect(spokenDigits("4829")).toBe("4 8 2 9");
  });

  it("narrows the cells only for 7 and 8 digits", () => {
    expect(cellClass(6)).toBe("");
    expect(cellClass(7)).not.toBe("");
    expect(cellClass(8)).not.toBe("");
  });
});

describe("code-field.tsx", () => {
  const source = readFileSync(join(__dirname, "..", "code-field.tsx"), "utf8");

  it("takes haptics from @/lib/haptics only", () => {
    expect(source).not.toMatch(/from\s+["']expo-haptics["']/);
    expect(source).toMatch(/from\s+["']@\/src\/functions\/haptics\.function["']/);
  });

  it("types no hex colour and no duration of its own", () => {
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(source).not.toMatch(/duration:\s*\d/);
  });

  it("never puts the shown code in a testID", () => {
    expect(source).not.toMatch(/testID=\{[^}]*\bcode\b/);
  });
});
