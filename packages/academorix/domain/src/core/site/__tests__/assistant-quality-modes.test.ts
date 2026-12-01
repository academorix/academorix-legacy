import { describe, expect, it } from "vitest";

import {
  ASSISTANT_QUALITY_MODES,
  DEFAULT_ASSISTANT_QUALITY_MODE,
  QUALITY_MODE_TRAITS,
  academyQualityMode,
  composerQualityMode,
  decideQualityMode,
  isAssistantQualityMode,
} from "../assistant-quality-modes";

describe("assistant quality modes (ACA-1515)", () => {
  it("names three modes, quickest first, and starts on Balanced", () => {
    expect(ASSISTANT_QUALITY_MODES).toEqual(["fast", "balanced", "smart"]);
    expect(DEFAULT_ASSISTANT_QUALITY_MODE).toBe("balanced");
  });

  it("a mode is one of the three words, never a model id", () => {
    for (const m of ASSISTANT_QUALITY_MODES) expect(isAssistantQualityMode(m)).toBe(true);
    for (const v of ["claude-sonnet-4-6", "deep", "main", "Fast", "", null, 1, undefined])
      expect(isAssistantQualityMode(v)).toBe(false);
  });

  it("a stored default that is not a mode reads as Balanced", () => {
    expect(academyQualityMode("smart")).toBe("smart");
    expect(academyQualityMode("turbo")).toBe("balanced");
    expect(academyQualityMode(null)).toBe("balanced");
  });

  describe("decideQualityMode", () => {
    it("nothing asked runs the academy's default", () => {
      for (const requested of [undefined, null, ""])
        expect(decideQualityMode({ requested, academyDefault: "fast", locked: false })).toEqual({
          ok: true,
          mode: "fast",
        });
    });

    it("an unlocked academy lets a member pick any mode", () => {
      for (const m of ASSISTANT_QUALITY_MODES)
        expect(decideQualityMode({ requested: m, academyDefault: "fast", locked: false })).toEqual({
          ok: true,
          mode: m,
        });
    });

    it("a locked academy refuses any other mode and accepts its own", () => {
      expect(
        decideQualityMode({ requested: "smart", academyDefault: "fast", locked: true }),
      ).toEqual({ ok: false, reason: "locked" });
      expect(
        decideQualityMode({ requested: "balanced", academyDefault: "fast", locked: true }),
      ).toEqual({ ok: false, reason: "locked" });
      expect(
        decideQualityMode({ requested: "fast", academyDefault: "fast", locked: true }),
      ).toEqual({
        ok: true,
        mode: "fast",
      });
      expect(decideQualityMode({ requested: null, academyDefault: "fast", locked: true })).toEqual({
        ok: true,
        mode: "fast",
      });
    });

    it("a value that is not a mode is refused, locked or not", () => {
      for (const locked of [true, false])
        for (const requested of ["claude-opus-4-1", "deep", 3, {}])
          expect(decideQualityMode({ requested, academyDefault: "balanced", locked })).toEqual({
            ok: false,
            reason: "unknown",
          });
    });

    it("a broken stored default is read as Balanced before the lock is checked", () => {
      expect(
        decideQualityMode({ requested: "balanced", academyDefault: "nonsense", locked: true }),
      ).toEqual({ ok: true, mode: "balanced" });
      expect(
        decideQualityMode({ requested: "smart", academyDefault: "nonsense", locked: true }),
      ).toEqual({ ok: false, reason: "locked" });
    });
  });

  it("the composer sends the academy's mode while locked, else the person's pick", () => {
    expect(composerQualityMode({ academyDefault: "smart", locked: true }, "fast")).toBe("smart");
    expect(composerQualityMode({ academyDefault: "smart", locked: false }, "fast")).toBe("fast");
    expect(composerQualityMode({ academyDefault: "smart", locked: false }, null)).toBe("smart");
  });

  it("each trait rises or falls one step per mode", () => {
    expect(QUALITY_MODE_TRAITS.fast).toEqual({ speed: 3, quality: 1, cost: 1 });
    expect(QUALITY_MODE_TRAITS.balanced).toEqual({ speed: 2, quality: 2, cost: 2 });
    expect(QUALITY_MODE_TRAITS.smart).toEqual({ speed: 1, quality: 3, cost: 3 });
  });
});
