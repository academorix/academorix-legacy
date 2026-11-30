import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { baselineDir, TEXT_SIZES } from "../baseline-dir.function.mjs";

describe("baselineDir", () => {
  const run = { device: "phone-s", locale: "en", theme: "light" };

  it("keeps the spec 050 layout for the default text size", () => {
    expect(baselineDir("b", run)).toBe(join("b", "phone-s", "en", "light"));
    expect(baselineDir("b", { ...run, textSize: "default" })).toBe(
      join("b", "phone-s", "en", "light"),
    );
  });

  it("keeps the largest text size apart (ACA-75)", () => {
    expect(baselineDir("b", { ...run, textSize: "largest" })).toBe(
      join("b", "phone-s", "en", "light", "largest"),
    );
  });

  it("refuses a text size it does not know", () => {
    expect(() => baselineDir("b", { ...run, textSize: "huge" })).toThrow(/unknown text size/);
    expect(TEXT_SIZES).toEqual(["default", "largest"]);
  });
});
