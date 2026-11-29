import { describe, expect, it } from "vitest";
import { APP_ICON_VARIANTS, DEFAULT_APP_ICON, isAppIconVariant } from "../app-icons";

describe("APP_ICON_VARIANTS", () => {
  it("is a small closed set with unique ids that includes the default", () => {
    const ids = APP_ICON_VARIANTS.map((v) => v.id);
    expect(ids.length).toBeLessThanOrEqual(10);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(DEFAULT_APP_ICON);
  });

  it("accepts only known variant ids", () => {
    expect(isAppIconVariant("paper")).toBe(true);
    expect(isAppIconVariant("academy-logo")).toBe(false);
    expect(isAppIconVariant(undefined)).toBe(false);
  });
});
