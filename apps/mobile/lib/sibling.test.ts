import { describe, expect, it } from "vitest";

import { SIBLING_COLOURS, siblingColour, siblingInitial } from "./sibling";

describe("sibling markers (spec 057 G11)", () => {
  it("gives a child the same colour every time, from the palette", () => {
    expect(siblingColour("ath_abc")).toBe(siblingColour("ath_abc"));
    expect(SIBLING_COLOURS).toContain(siblingColour("ath_xyz"));
  });
  it("spreads children across colours", () => {
    const ids = Array.from({ length: 20 }, (_, i) => `ath_${i}`);
    expect(new Set(ids.map(siblingColour)).size).toBeGreaterThan(2);
  });
  it("uses the first letter of the first name in any script", () => {
    expect(siblingInitial("adam")).toBe("A");
    expect(siblingInitial(" ليلى")).toBe("ل");
    expect(siblingInitial("")).toBe("?");
  });
});
