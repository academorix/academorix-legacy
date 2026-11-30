import { describe, expect, it } from "vitest";

import { screenSafeEdges } from "../screen-insets.function";

describe("screenSafeEdges", () => {
  it("pads the top on Android, where edge-to-edge draws a header-less screen under the status bar", () => {
    expect(screenSafeEdges("android")).toEqual(["top"]);
  });
  it("leaves iOS to the scroll view's automatic content inset (no double padding)", () => {
    expect(screenSafeEdges("ios")).toEqual([]);
  });
  it("adds nothing on other platforms", () => {
    expect(screenSafeEdges("web")).toEqual([]);
  });
});
