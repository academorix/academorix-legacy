/** Brand import: the proposal matched to the theme, only kept fields patched, the logo only as a copy. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  brandImportChoices,
  brandImportPatch,
  cleanWebsite,
} from "../../src/functions/brand-import.function.ts";

const proposal = {
  domain: "oryx.example",
  name: "Oryx Academy",
  logoUrl: "https://cdn.provider.example/oryx.png",
  logoDarkUrl: null,
  colors: [
    { hex: "#0A7A3B", role: "primary" },
    { hex: "#F2C200", role: "accent" },
    { hex: "not-a-colour", role: "other" },
  ],
  fonts: [
    { family: "Inter", role: "body" },
    { family: "Barlow", role: "heading" },
  ],
};
const fonts = [
  { id: "inter", label: "Inter" },
  { id: "barlow", label: "Barlow" },
];

describe("brand import", () => {
  it("matches colours and the heading font to what the theme accepts", () => {
    assert.deepEqual(brandImportChoices(proposal, fonts), {
      logo: "https://cdn.provider.example/oryx.png",
      primary: "#0a7a3b",
      accent: "#f2c200",
      fontId: "barlow",
    });
  });

  it("patches only kept fields, and the logo only as the academy's own copy", () => {
    const c = brandImportChoices(proposal, fonts);
    assert.deepEqual(brandImportPatch(c, new Set(["primary"]), null), { primary: "#0a7a3b" });
    assert.deepEqual(brandImportPatch(c, new Set(["logo"]), null), {});
    assert.deepEqual(brandImportPatch(c, new Set(["logo", "font"]), "fil_1"), {
      logoLight: "fil_1",
      fontId: "barlow",
    });
  });

  it("cleans the website input", () => {
    assert.equal(cleanWebsite(" oryx.example "), "oryx.example");
    assert.equal(cleanWebsite("two words"), null);
    assert.equal(cleanWebsite(""), null);
  });
});
