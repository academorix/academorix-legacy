import { describe, expect, it } from "vitest";

import { COMMUNITY_QUICK_REACTIONS } from "../../community/emoji";
import { validateReaction } from "../../messaging/chat";
import {
  DEFAULT_QUICK_REACTIONS,
  QUICK_REACTION_CHOICES,
  QUICK_REACTION_COUNT,
  QUICK_REACTION_SURFACES,
  effectiveQuickReactions,
  isQuickReactionChoice,
  isQuickReactionSurface,
  normaliseQuickReactions,
  quickReactionsChanges,
  quickReactionsError,
  quickReactionsShown,
  quickReactionsView,
  sameQuickReactions,
} from "../quick-reactions";

/* Academy quick reactions (L3, ACA-1839): exactly three, known reactions, no repeats. */

describe("the reaction list an academy picks from", () => {
  it("is the picker's list, each emoji once", () => {
    expect(QUICK_REACTION_CHOICES.length).toBeGreaterThan(QUICK_REACTION_COUNT);
    expect(new Set(QUICK_REACTION_CHOICES).size).toBe(QUICK_REACTION_CHOICES.length);
  });

  it("holds only reactions every reaction endpoint accepts", () => {
    for (const e of QUICK_REACTION_CHOICES) expect(validateReaction(e), e).toBeNull();
  });

  it("covers what both surfaces offered before, and both defaults", () => {
    for (const e of COMMUNITY_QUICK_REACTIONS) expect(isQuickReactionChoice(e), e).toBe(true);
    for (const e of ["👍", "❤️", "😂", "😮", "🙏", "👏"])
      expect(isQuickReactionChoice(e), e).toBe(true);
    for (const s of QUICK_REACTION_SURFACES) {
      expect(DEFAULT_QUICK_REACTIONS[s]).toHaveLength(QUICK_REACTION_COUNT);
      expect(quickReactionsError(DEFAULT_QUICK_REACTIONS[s])).toBeNull();
    }
  });

  it("knows its two surfaces only", () => {
    expect(isQuickReactionSurface("community")).toBe(true);
    expect(isQuickReactionSurface("messaging")).toBe(true);
    expect(isQuickReactionSurface("activity")).toBe(false);
    expect(isQuickReactionSurface(null)).toBe(false);
  });
});

describe("quickReactionsError", () => {
  it("accepts exactly three different known reactions", () => {
    expect(quickReactionsError(["⚽", "👏", "🏆"])).toBeNull();
  });

  it("refuses fewer or more than three", () => {
    expect(quickReactionsError([])).toMatch(/exactly three/);
    expect(quickReactionsError(["⚽", "👏"])).toMatch(/exactly three/);
    expect(quickReactionsError(["⚽", "👏", "🏆", "🔥"])).toMatch(/exactly three/);
  });

  it("refuses anything that is not a list", () => {
    expect(quickReactionsError(null)).toMatch(/exactly three/);
    expect(quickReactionsError("⚽👏🏆")).toMatch(/exactly three/);
    expect(quickReactionsError({ 0: "⚽", 1: "👏", 2: "🏆", length: 3 })).toMatch(/exactly three/);
  });

  it("refuses a reaction outside the list, text and non-strings", () => {
    expect(quickReactionsError(["⚽", "👏", "🦄"])).toMatch(/reaction list/);
    expect(quickReactionsError(["⚽", "👏", "lol"])).toMatch(/reaction list/);
    expect(quickReactionsError(["⚽", "👏", 3])).toMatch(/reaction list/);
    expect(quickReactionsError(["⚽", "👏", ""])).toMatch(/reaction list/);
  });

  it("refuses an untrimmed entry until it is normalised", () => {
    expect(quickReactionsError(["⚽ ", "👏", "🏆"])).toMatch(/reaction list/);
    expect(quickReactionsError(normaliseQuickReactions([" ⚽ ", "👏", "🏆"]))).toBeNull();
    expect(normaliseQuickReactions("x")).toBe("x");
    expect(normaliseQuickReactions([1, " ⚽"])).toEqual([1, "⚽"]);
  });

  it("refuses the same reaction twice", () => {
    expect(quickReactionsError(["⚽", "⚽", "🏆"])).toMatch(/different/);
  });
});

describe("the set in effect", () => {
  it("is the stored set when it is valid", () => {
    expect(effectiveQuickReactions(["⚽", "👏", "🏆"], "community")).toEqual(["⚽", "👏", "🏆"]);
  });

  it("is the surface's default when nothing valid is stored", () => {
    expect(effectiveQuickReactions(null, "community")).toEqual(["❤️", "👏", "🔥"]);
    expect(effectiveQuickReactions(["⚽"], "messaging")).toEqual(["👍", "❤️", "😂"]);
    expect(effectiveQuickReactions(["⚽", "⚽", "🏆"], "messaging")).toEqual(["👍", "❤️", "😂"]);
  });

  it("is what the surface offered before while the academy's quick reactions are off", () => {
    expect(
      quickReactionsShown(false, ["⚽", "👏", "🏆"], "community", COMMUNITY_QUICK_REACTIONS),
    ).toEqual([...COMMUNITY_QUICK_REACTIONS]);
    expect(
      quickReactionsShown(true, ["⚽", "👏", "🏆"], "community", COMMUNITY_QUICK_REACTIONS),
    ).toEqual(["⚽", "👏", "🏆"]);
    expect(quickReactionsShown(true, null, "community", COMMUNITY_QUICK_REACTIONS)).toEqual([
      "❤️",
      "👏",
      "🔥",
    ]);
  });
});

describe("the view and the audit row", () => {
  it("says whether the default shows and carries the server's canManage", () => {
    const own = quickReactionsView("community", ["⚽", "👏", "🏆"], true);
    expect(own).toMatchObject({
      surface: "community",
      reactions: ["⚽", "👏", "🏆"],
      count: 3,
      isDefault: false,
      canManage: true,
    });
    expect(own.choices).toBe(QUICK_REACTION_CHOICES);
    expect(quickReactionsView("messaging", null, false)).toMatchObject({
      reactions: ["👍", "❤️", "😂"],
      isDefault: true,
      canManage: false,
    });
  });

  it("records the emoji before and after, and nothing for no change", () => {
    expect(quickReactionsChanges(["❤️", "👏", "🔥"], ["⚽", "👏", "🏆"])).toEqual([
      {
        field: "quickReactions",
        before: ["❤️", "👏", "🔥"],
        after: ["⚽", "👏", "🏆"],
        class: "public",
      },
    ]);
    expect(quickReactionsChanges(["⚽", "👏", "🏆"], ["⚽", "👏", "🏆"])).toEqual([]);
    expect(sameQuickReactions(["⚽", "👏", "🏆"], ["👏", "⚽", "🏆"])).toBe(false);
  });
});
