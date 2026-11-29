import { describe, expect, it } from "vitest";

import { myReaction, nextReaction, reactionTapChanges } from "../community-reactions";

const summary = (emoji: string, count: number, mine = false) => ({ emoji, count, mine });

describe("myReaction", () => {
  it("is the emoji marked mine", () => {
    expect(myReaction([summary("👍", 3), summary("❤️", 1, true)])).toBe("❤️");
  });

  it("is null when none is mine or there are no reactions", () => {
    expect(myReaction([summary("👍", 3)])).toBeNull();
    expect(myReaction([])).toBeNull();
  });
});

describe("nextReaction", () => {
  it("sets an emoji when I have none or a different one", () => {
    expect(nextReaction(null, "👍")).toBe("👍");
    expect(nextReaction("❤️", "👍")).toBe("👍");
  });

  it("removes my reaction when the same emoji is tapped again", () => {
    expect(nextReaction("👍", "👍")).toBeNull();
  });
});

describe("reactionTapChanges", () => {
  it("lets every tap through by default, so a second tap can remove", () => {
    expect(reactionTapChanges("👍", "👍")).toBe(true);
    expect(reactionTapChanges(null, "👍")).toBe(true);
  });

  it("with onlyAdd (double tap) never removes: the same emoji does nothing", () => {
    expect(reactionTapChanges("👍", "👍", { onlyAdd: true })).toBe(false);
    expect(reactionTapChanges(null, "👍", { onlyAdd: true })).toBe(true);
    expect(reactionTapChanges("❤️", "👍", { onlyAdd: true })).toBe(true);
  });
});
