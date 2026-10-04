import { computeTheme, defineFonts, definePresets, EMPTY_TENANT_THEME } from "@academorix/theming";
import { toEmailPalette } from "@academorix/theming/email";
import { describe, expect, it } from "vitest";

import { EMAIL_TEMPLATES, renderEmail, type EmailTemplates } from "./index";
import { color } from "./tokens";

/*
 * Spec 043, 4.3 / 4.4: academy mail takes the academy's band + keyline from the theme's email
 * palette; the "Powered by" footer is unchanged; without a palette the frame is the
 * Academorix night band and volt rule.
 */
const defs = {
  fonts: defineFonts({
    baseline: { sans: "a", display: "b", arabic: "c", arabicDisplay: "d" },
    fonts: [],
  }),
  presets: definePresets([]),
};
const base = EMAIL_TEMPLATES.announcement.PreviewProps as EmailTemplates["announcement"];

describe("academy email palette", () => {
  it("paints the band and keyline from the academy theme, keeps Powered by", async () => {
    const out = computeTheme({ ...EMPTY_TENANT_THEME, primary: "#1d4ed8" }, null, defs);
    const palette = toEmailPalette(out, "oklch(0.145 0.006 125)")!;
    const html = (
      await renderEmail("announcement", { ...base, academy: { ...base.academy!, palette } })
    ).html.toLowerCase();
    expect(html).toContain(palette.band);
    expect(html).toContain(`4px solid ${palette.keyline}`);
    expect(html).toContain("powered by");
  });

  it("without a palette the frame stays night + volt", async () => {
    const html = (await renderEmail("announcement", base)).html.toLowerCase();
    expect(html).toContain(`4px solid ${color.volt}`);
  });
});
