import { describe, expect, it } from "vitest";

import { findHexOffenders, hasHex } from "../hex-colours.mjs";

describe("hasHex", () => {
  it("finds 3- and 6-digit colours in code and class names", () => {
    expect(hasHex('<Check color="#ffffff" />')).toBe(true);
    expect(hasHex('className="bg-[#c6f432]"')).toBe(true);
    expect(hasHex('color: "#fff",')).toBe(true);
  });

  it("ignores comments, entities and jersey numbers", () => {
    expect(hasHex("// was #B5FF56\nconst a = 1;")).toBe(false);
    expect(hasHex("&#123; and `#${n}` and #10")).toBe(false);
  });
});

describe("findHexOffenders", () => {
  it("flags tsx outside the allow-list only", () => {
    const files = {
      "components/viz/meter.tsx": 'fill="#B5FF56"',
      "src/components/studio/board-view.tsx": 'stroke="#1a1a1a"',
      "components/viz/palette.ts": '"#B5FF56"',
      "components/viz/meter.test.tsx": '"#B5FF56"',
      "app/home.tsx": 'className="bg-accent"',
    };
    expect(findHexOffenders(files)).toEqual(["components/viz/meter.tsx"]);
  });
});
