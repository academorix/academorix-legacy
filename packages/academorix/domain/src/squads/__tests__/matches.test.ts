import { describe, it, expect } from "vitest";
import { validateResultInput, validateLineup } from "../matches";
import type { Id } from "../../core/ids";

describe("matches", () => {
  describe("validateResultInput", () => {
    it("accepts valid score input for football", () => {
      const result = validateResultInput("football", { kind: "score", home: 2, away: 1 });
      expect(result).toEqual({ ok: true });
    });

    it("rejects sets input for football", () => {
      const result = validateResultInput("football", {
        kind: "sets",
        sets: [{ home: 6, away: 4 }],
      });
      expect(result).toEqual({ ok: false, reason: "This sport uses score scoring" });
    });

    it("accepts valid sets input for tennis", () => {
      const result = validateResultInput("tennis", {
        kind: "sets",
        sets: [
          { home: 6, away: 4 },
          { home: 7, away: 5 },
        ],
      });
      expect(result).toEqual({ ok: true });
    });

    it("rejects score input for tennis", () => {
      const result = validateResultInput("tennis", { kind: "score", home: 2, away: 1 });
      expect(result).toEqual({ ok: false, reason: "This sport uses sets scoring" });
    });

    it("rejects manual entry for swimming", () => {
      const result = validateResultInput("swimming", { kind: "score", home: 0, away: 0 });
      expect(result).toEqual({ ok: false, reason: "This sport doesn't use score-based results" });
    });
  });

  describe("validateLineup", () => {
    const athlete1 = "ath_1" as Id<"athlete">;
    const athlete2 = "ath_2" as Id<"athlete">;
    const athlete3 = "ath_3" as Id<"athlete">;
    const roster = [athlete1, athlete2, athlete3];

    it("accepts valid lineup for generic sport", () => {
      const result = validateLineup("generic", [athlete1, athlete2], [athlete3], roster);
      expect(result).toEqual({ ok: true });
    });

    it("rejects lineup with duplicate athletes", () => {
      const result = validateLineup("generic", [athlete1, athlete1], [], roster);
      expect(result).toEqual({ ok: false, reasons: ["Athletes can't appear multiple times"] });
    });

    it("rejects lineup with athletes not on roster", () => {
      const other = "ath_other" as Id<"athlete">;
      const result = validateLineup("generic", [other], [], roster);
      expect(result).toEqual({
        ok: false,
        reasons: expect.arrayContaining([`Athlete ${other} is not on the roster`]),
      });
    });

    it("validates team size for football", () => {
      const result = validateLineup("football", [athlete1, athlete2], [], roster);
      expect(result).toEqual({
        ok: false,
        reasons: expect.arrayContaining(["Expected 11 starters, got 2"]),
      });
    });
  });
});
