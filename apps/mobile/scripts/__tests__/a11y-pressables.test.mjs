import { describe, expect, it } from "vitest";

import { findUnlabelledPressables, unlabelledPressableLines } from "../a11y-pressables.mjs";

describe("unlabelledPressableLines", () => {
  it("names what is missing", () => {
    expect(unlabelledPressableLines("<Pressable onPress={go}>")).toEqual(["1 role+label"]);
    expect(
      unlabelledPressableLines(
        'a\n<Pressable\n  accessibilityRole="button"\n  onPress={() => go()}\n>',
      ),
    ).toEqual(["2 label"]);
    expect(
      unlabelledPressableLines("<Pressable accessibilityLabel={x} onPress={close} />"),
    ).toEqual(["1 role"]);
  });

  it("accepts a labelled pressable, aria props and spread props", () => {
    expect(
      unlabelledPressableLines(
        '<Pressable accessibilityRole="button" accessibilityLabel={l} onPress={() => go()}>',
      ),
    ).toEqual([]);
    expect(unlabelledPressableLines('<PressableFeedback role="button" aria-label={l}>')).toEqual(
      [],
    );
    expect(unlabelledPressableLines("<Pressable {...rest}>")).toEqual([]);
  });

  it("ignores names that only start with Pressable", () => {
    expect(unlabelledPressableLines("<PressableScale onPress={go}>")).toEqual([]);
  });

  it("ignores the compound parts of PressableFeedback (visual layers, not pressables)", () => {
    expect(unlabelledPressableLines("<PressableFeedback.Highlight />")).toEqual([]);
    expect(unlabelledPressableLines("<PressableFeedback.Scale>")).toEqual([]);
    expect(unlabelledPressableLines("<PressableFeedback onPress={go}>")).toEqual(["1 role+label"]);
  });
});

describe("findUnlabelledPressables", () => {
  it("reports path:line for tsx files only, skipping tests", () => {
    const files = {
      "app/a.tsx": "<Pressable onPress={go}>",
      "app/b.tsx": '<Pressable accessibilityRole="button" accessibilityLabel={l}>',
      "app/a.test.tsx": "<Pressable>",
      "lib/c.ts": "<Pressable>",
    };
    expect(findUnlabelledPressables(files)).toEqual(["app/a.tsx:1 role+label"]);
  });
});
