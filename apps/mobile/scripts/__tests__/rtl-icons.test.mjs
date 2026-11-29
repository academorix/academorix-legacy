import { describe, expect, it } from "vitest";

import { findUnmirroredIcons, unmirroredIconLines } from "../rtl-icons.mjs";

describe("unmirroredIconLines", () => {
  it("flags a directional glyph without mirror", () => {
    expect(unmirroredIconLines("<Icon as={Send} size={18} />")).toEqual([1]);
    expect(unmirroredIconLines("a\n<Icon\n  as={ChevronRight}\n  size={18}\n/>")).toEqual([2]);
  });

  it("accepts mirror, conditional mirror and non-directional glyphs", () => {
    expect(unmirroredIconLines("<Icon as={ChevronRight} mirror size={18} />")).toEqual([]);
    expect(
      unmirroredIconLines("<Icon as={open ? ChevronDown : ChevronRight} mirror={!open} />"),
    ).toEqual([]);
    expect(unmirroredIconLines("<Icon as={Search} size={18} />")).toEqual([]);
    expect(unmirroredIconLines("<Icon as={ExternalLink} size={16} />")).toEqual([]);
  });

  it("does not match a name that only contains a directional one", () => {
    expect(unmirroredIconLines("<Icon as={SendToBack} />")).toEqual([]);
  });
});

describe("findUnmirroredIcons", () => {
  it("reports path:line for tsx files only, skipping tests", () => {
    const files = {
      "app/a.tsx": '<Icon as={LogOut} color="danger" />',
      "app/b.tsx": '<Icon as={LogOut} mirror color="danger" />',
      "app/a.test.tsx": "<Icon as={LogOut} />",
      "lib/c.ts": "<Icon as={LogOut} />",
    };
    expect(findUnmirroredIcons(files)).toEqual(["app/a.tsx:1"]);
  });
});
