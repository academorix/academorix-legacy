import { describe, expect, it } from "vitest";

import { SHORT_WINDOW, illustrationWidth } from "../illustration-size";

describe("illustrationWidth", () => {
  it("keeps the asked width on a regular phone", () => {
    expect(illustrationWidth(160, 844)).toBe(160);
    expect(illustrationWidth(120, SHORT_WINDOW)).toBe(120);
  });

  it("shrinks heroes on a short phone (iPhone SE, 667 pt)", () => {
    expect(illustrationWidth(160, 667)).toBe(112);
    expect(illustrationWidth(200, 667)).toBe(140);
    expect(illustrationWidth(280, 667)).toBe(196);
  });

  it("never goes below 96 pt, and never grows a small one", () => {
    expect(illustrationWidth(120, 667)).toBe(96);
    expect(illustrationWidth(112, 667)).toBe(96);
    expect(illustrationWidth(80, 667)).toBe(80);
  });

  it("ignores a window not measured yet", () => {
    expect(illustrationWidth(160, 0)).toBe(160);
  });
});
