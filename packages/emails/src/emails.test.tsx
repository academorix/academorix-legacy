import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  EMAIL_TEMPLATES,
  renderEmail,
  type AnnouncementEmailProps,
  type EmailTemplateName,
} from "./index";
import { oklchToHex, parseOklch } from "./oklch";
import { color, TOKEN_SOURCE } from "./tokens";

describe("brand tokens", () => {
  it("match @academorix/brand/tokens.css (light)", () => {
    const css = readFileSync(
      fileURLToPath(new URL("../../brand/tokens.css", import.meta.url)),
      "utf8",
    );
    const light = css.split("}")[0]!;
    for (const [key, name] of Object.entries(TOKEN_SOURCE)) {
      const m = new RegExp(`--${name}:\\s*([^;]+);`).exec(light);
      const parsed = m ? parseOklch(m[1]!) : null;
      expect(parsed, `--${name} missing from tokens.css`).not.toBeNull();
      expect(color[key as keyof typeof color], `--${name}`).toBe(oklchToHex(...parsed!));
    }
  });
});

describe("templates", () => {
  for (const name of Object.keys(EMAIL_TEMPLATES) as EmailTemplateName[]) {
    it(`renders ${name} with its preview props`, async () => {
      const props = (EMAIL_TEMPLATES[name] as unknown as { PreviewProps: never }).PreviewProps;
      const out = await renderEmail(name, props);
      expect(out.subject.length).toBeGreaterThan(3);
      expect(out.html).toContain("<!DOCTYPE html");
      expect(out.html).toContain("Elite Sports Academy");
      expect(out.html).not.toMatch(/oklch\(/);
      expect(out.text.length).toBeGreaterThan(20);
    });
  }

  it("mandatory templates explain instead of offering to unsubscribe", async () => {
    const pickup = await renderEmail(
      "pickup-notice",
      (EMAIL_TEMPLATES["pickup-notice"] as unknown as { PreviewProps: never }).PreviewProps,
    );
    expect(pickup.html).toContain("can&#x27;t be turned off");
    expect(pickup.html).not.toContain("Manage notifications");
    const ann = await renderEmail(
      "announcement",
      (EMAIL_TEMPLATES.announcement as unknown as { PreviewProps: never }).PreviewProps,
    );
    expect(ann.html).toContain("Manage notifications");
  });

  it("renders right-to-left for Arabic", async () => {
    const base = (
      EMAIL_TEMPLATES.announcement as unknown as { PreviewProps: AnnouncementEmailProps }
    ).PreviewProps;
    const out = await renderEmail("announcement", { ...base, locale: "ar" });
    expect(out.html).toContain('dir="rtl"');
  });
});
