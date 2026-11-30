import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { academyThemeInput } from "../academy-theme.function";

/* ACA-2145: the signed-in console paints the academy's colour, as the invite page did. */

const branding = {
  logo: { light: "https://cdn.example/elite.png", dark: null },
  theme: { brandColor: "#1D4ED8" },
};

describe("academyThemeInput", () => {
  it("fills an academy with no saved theme from its branding (no Academorix lime)", () => {
    const input = academyThemeInput(null, branding);
    assert.equal(input?.primary, "#1D4ED8");
    assert.deepEqual(input?.logo, { light: "https://cdn.example/elite.png", dark: null });
  });

  it("keeps the saved theme field by field and fills only a missing colour", () => {
    const input = academyThemeInput(
      { primary: null, logo: { light: "fil_a", dark: "fil_b" }, radius: "lg" },
      branding,
    );
    assert.equal(input?.primary, "#1D4ED8");
    assert.deepEqual(input?.logo, { light: "fil_a", dark: "fil_b" });
    assert.equal(input?.radius, "lg");
  });

  it("never replaces a saved colour", () => {
    const input = academyThemeInput({ primary: "#B91C1C", logo: {} }, branding);
    assert.equal(input?.primary, "#B91C1C");
  });

  it("answers the baseline (null) when there is nothing of the academy's to paint", () => {
    assert.equal(academyThemeInput(null, null), null);
    assert.equal(academyThemeInput(null, { logo: { light: null, dark: null }, theme: null }), null);
  });

  it("ignores a colour that is not a hex value", () => {
    const input = academyThemeInput(null, {
      logo: { light: null, dark: null },
      theme: { brandColor: "red; background:url(x)" },
    });
    assert.equal(input, null);
  });
});
