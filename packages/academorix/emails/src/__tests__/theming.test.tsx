import { computeTheme, defineFonts, definePresets, EMPTY_TENANT_THEME } from "@academorix/theming";
import { toEmailPalette } from "@academorix/theming/email";
import { describe, expect, it } from "vitest";

import {
  BRANDING_PREVIEW_TEMPLATES,
  brandOf,
  EMAIL_TEMPLATES,
  renderBrandingPreview,
  renderEmail,
  type EmailTemplates,
} from "../index";
import { color } from "../core/tokens";

/*
 * Spec 043, 4.3 / 4.4: academy mail takes its colours from the theme's email palette (the button,
 * links, soft tints and header bars; since 26 Nov the frame draws no band); the signature footer
 * is unchanged; without a palette the frame keeps Academorix's volt bars and ink button.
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
  it("paints the header bars from the academy theme, draws no band, keeps the signature", async () => {
    const out = computeTheme({ ...EMPTY_TENANT_THEME, primary: "#1d4ed8" }, null, defs);
    const palette = toEmailPalette(out, "oklch(0.145 0.006 125)")!;
    const html = (
      await renderEmail("announcement", { ...base, academy: { ...base.academy!, palette } })
    ).html.toLowerCase();
    const link = brandOf(palette).link;
    expect(html).toMatch(new RegExp(`class="ax-bars"[^>]*transparent [\\d.]+px, ${link} `));
    // One surface: no ground in the academy's band colour.
    expect(html).not.toContain(`bgcolor="${palette.band}"`);
    expect(html).toContain("sent for");
  });

  it("without a palette: volt bars, no night band, the ink button and its lime keyline", async () => {
    const html = (await renderEmail("announcement", base)).html.toLowerCase();
    expect(html).not.toContain(`bgcolor="${color.night}"`);
    expect(html).toMatch(new RegExp(`class="ax-bars"[^>]*transparent [\\d.]+px, ${color.volt} `));
    expect(html).toContain(
      `background-color:${color.ink};color:${color.chalk};border:2px solid ${color.volt}`,
    );
  });
});

/* #65: fully academy-branded mail — button, links, logo pair, footer contact. */
describe("academy-branded email (#65)", () => {
  const out = computeTheme({ ...EMPTY_TENANT_THEME, primary: "#2a0f0f" }, null, defs);
  const palette = toEmailPalette(out, "oklch(0.145 0.006 125)")!;
  const academy = { name: "Kouta's", logoUrl: "https://cdn.example/light.png", palette };

  it("paints the button and links in the academy colours, also in the Outlook dark sheet", async () => {
    const html = (
      await renderEmail("magic-link", { url: "https://x.example/m?t=1", academy })
    ).html.toLowerCase();
    expect(html).toContain(`background-color:${palette.accent}`);
    expect(html).toContain(`[data-ogsb] .ax-cta { background-color: ${palette.accent}`);
    expect(html).not.toContain(`background-color:${color.volt}`);
  });

  it("names the academy in the sign-in subject and title", async () => {
    const r = await renderEmail("magic-link", { url: "https://x.example/m", academy });
    expect(r.subject).toBe("Your Kouta's sign-in link");
    expect(r.html).toContain("Sign in to Kouta&#x27;s");
  });

  it("puts the dark-background logo on the band, untiled", async () => {
    const html = (
      await renderEmail("magic-link", {
        url: "https://x.example/m",
        academy: { ...academy, logoDarkUrl: "https://cdn.example/dark.png" },
      })
    ).html;
    expect(html).toContain("https://cdn.example/dark.png");
    expect(html).not.toContain("https://cdn.example/light.png");
  });

  it("shows the footer contact and https social links only", async () => {
    const html = (
      await renderEmail("payment-due", {
        ...(EMAIL_TEMPLATES["payment-due"].PreviewProps as EmailTemplates["payment-due"]),
        academy: {
          ...academy,
          contact: {
            address: "12 Marina Walk, Dubai",
            phone: "+971 4 123 4567",
            email: "hello@kouta.example",
            website: "https://kouta.example",
            socials: ["https://www.instagram.com/kouta", "javascript:alert(1)"],
          },
        },
      })
    ).html;
    expect(html).toContain("12 Marina Walk, Dubai");
    expect(html).toContain("+971 4 123 4567");
    expect(html).toContain('href="https://www.instagram.com/kouta"');
    expect(html).toContain(">Instagram<");
    expect(html).not.toContain("javascript:");
  });

  it("ignores palette values that aren't plain hex", () => {
    expect(brandOf({ ...palette, accent: "red;}</style><script>" }).accent).toBe(color.ink);
  });

  it("previews every branding email in the academy frame", async () => {
    for (const name of BRANDING_PREVIEW_TEMPLATES) {
      const r = await renderBrandingPreview(name, academy, "ar");
      expect(r.html, name).toContain("Kouta");
      expect(r.html, name).toContain('dir="rtl"');
    }
  });
});
