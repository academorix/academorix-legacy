import { describe, expect, it } from "vitest";

import {
  barePressableLines,
  countBarePressables,
  pressableRegressions,
} from "../pressed-state.mjs";

describe("barePressableLines", () => {
  it("flags a bare Pressable with no pressed state", () => {
    const src = `<View>\n  <Pressable\n    accessibilityRole="button"\n    onPress={go}\n  >\n  </Pressable>\n</View>`;
    expect(barePressableLines(src)).toEqual([2]);
  });

  it("passes an active: class, a style function, a prop spread and PressableScale", () => {
    const src = [
      `<Pressable className="p-2 active:opacity-70" onPress={a} />`,
      `<Pressable style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })} onPress={b} />`,
      `<Pressable {...rest} />`,
      `<PressableScale testID="x" onPress={c} />`,
    ].join("\n");
    expect(barePressableLines(src)).toEqual([]);
  });

  it("passes a pressed-ok comment on the line before or the same line", () => {
    const src = `// pressed-ok: a backdrop\n<Pressable onPress={a} />\n<Pressable onPress={b} /> {/* pressed-ok: hold */}`;
    expect(barePressableLines(src)).toEqual([]);
  });

  it("keeps an inline arrow function inside the tag", () => {
    expect(barePressableLines(`<Pressable onPress={() => go()} className="p-2">`)).toEqual([1]);
  });
});

describe("countBarePressables and pressableRegressions", () => {
  const files = {
    "app/a.tsx": `<Pressable onPress={a} />\n<Pressable onPress={b} />`,
    "app/b.tsx": `<Pressable className="active:opacity-70" onPress={a} />`,
    "app/c.test.tsx": `<Pressable onPress={a} />`,
    "lib/d.ts": `<Pressable onPress={a} />`,
  };

  it("counts per tsx file and skips tests and non-tsx", () => {
    expect(countBarePressables(files)).toEqual({ "app/a.tsx": 2 });
  });

  it("fails only when a file grows past its baseline or is new", () => {
    expect(pressableRegressions({ "app/a.tsx": 2 }, { "app/a.tsx": 2 })).toEqual([]);
    expect(pressableRegressions({ "app/a.tsx": 1 }, { "app/a.tsx": 2 })).toEqual([]);
    expect(pressableRegressions({ "app/a.tsx": 3 }, { "app/a.tsx": 2 })).toHaveLength(1);
    expect(pressableRegressions({ "app/new.tsx": 1 }, {})).toHaveLength(1);
  });
});
