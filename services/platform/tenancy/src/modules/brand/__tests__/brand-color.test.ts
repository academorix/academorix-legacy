import { describe, expect, it } from "vitest";

import { brandColorOf } from "../functions/brand-color.function";

describe("brandColorOf (#18)", () => {
  it("answers the theme primary over the sign-up default", () => {
    expect(brandColorOf({ brandColor: "#0E7C66", theme: { primary: "#2a0f0f" } })).toBe("#2A0F0F");
  });
  it("converts a stored oklch primary to hex", () => {
    expect(brandColorOf({ brandColor: "#0E7C66", theme: { primary: "oklch(0 0 0)" } })).toBe(
      "#000000",
    );
  });
  it("falls back to the column without a theme colour", () => {
    expect(brandColorOf({ brandColor: "#0E7C66", theme: null })).toBe("#0E7C66");
    expect(brandColorOf({ brandColor: "#0E7C66", theme: { primary: "nope" } })).toBe("#0E7C66");
  });
});
