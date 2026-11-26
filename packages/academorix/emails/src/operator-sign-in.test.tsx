import { describe, expect, it } from "vitest";

import { TEXT_CONTRAST } from "./components/brand";
import { contrast } from "./components/contrast";
import { DARK_HOOK } from "./components/dark-mode";
import { EMAIL_LOCALES } from "./i18n";
import { renderEmail } from "./index";
import { color, dark } from "./tokens";

/*
 * The Ops sign-in email (ACA-2432): its button is the brand's primary, dark label on lime, in a
 * light client and in a dark one (ours: `prefers-color-scheme`, and Outlook's `data-ogsc` /
 * `data-ogsb` markers), and every text pair in it reaches WCAG AA (4.5:1) in each. The generic
 * audit of every template is `schemes.test.tsx`; this pins the one the owner reported.
 */

const props = { url: "https://ops.academorix.com/sign-in/link#t=preview", code: "123456" };

const styleOf = (tag: string): Record<string, string> => {
  const s = /style="([^"]*)"/.exec(tag)?.[1] ?? "";
  return Object.fromEntries(
    s
      .split(";")
      .map((d) => d.split(":").map((x) => x.trim()))
      .filter((p): p is [string, string] => p.length === 2 && Boolean(p[0])),
  );
};

/** The declarations of the first rule for `selector` in `css`. */
const darkRule = (css: string, selector: string): Record<string, string> => {
  const body = new RegExp(`${selector.replace(/[[\]().]/g, "\\$&")} \\{([^}]*)\\}`).exec(css)?.[1];
  return Object.fromEntries(
    (body ?? "")
      .split(";")
      .map((d) =>
        d
          .replace("!important", "")
          .split(":")
          .map((x) => x.trim()),
      )
      .filter((p): p is [string, string] => p.length === 2 && Boolean(p[0])),
  );
};

describe("operator sign-in email", () => {
  for (const locale of EMAIL_LOCALES) {
    it(`the button is dark on lime, light and dark (${locale})`, async () => {
      const { html } = await renderEmail("operator-sign-in", { ...props, locale });
      const tags = [...html.matchAll(new RegExp(`<(a|span) class="${DARK_HOOK.cta}"[^>]*>`, "g"))];
      // The link and its label both carry the pair.
      expect(tags.map((m) => m[1])).toEqual(["a", "span"]);
      for (const [tag] of tags) {
        const s = styleOf(tag);
        expect(s["background-color"]).toBe(color.volt);
        expect(s.color).toBe(color.graphite);
      }
      expect(contrast(color.graphite, color.volt)).toBeGreaterThanOrEqual(TEXT_CONTRAST);

      const css = /<style>([\s\S]*?)<\/style>/g;
      const sheet = [...html.matchAll(css)].map((m) => m[1]).join("\n");
      const media = /@media \(prefers-color-scheme: dark\) \{([\s\S]*?)\n\}/.exec(sheet)?.[1] ?? "";
      const inDark = darkRule(media, `.${DARK_HOOK.cta}`);
      expect(inDark.color).toBe(color.graphite);
      expect(inDark["background-color"]).toBe(color.volt);
      expect(darkRule(sheet, `[data-ogsc] .${DARK_HOOK.cta}`).color).toBe(color.graphite);
      expect(darkRule(sheet, `[data-ogsb] .${DARK_HOOK.cta}`)["background-color"]).toBe(color.volt);
      // The words around it, in the dark scheme, on every dark ground the card uses.
      for (const hook of [DARK_HOOK.text, DARK_HOOK.muted, DARK_HOOK.link]) {
        const c = darkRule(media, `.${hook}`).color!;
        for (const g of [dark.surface, dark.surfaceSecondary, dark.surfaceTertiary])
          expect(contrast(c, g), `${hook} on ${g}`).toBeGreaterThanOrEqual(TEXT_CONTRAST);
      }
    });
  }
});
