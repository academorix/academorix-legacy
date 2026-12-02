import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { computeTheme, defineFonts, definePresets, EMPTY_TENANT_THEME } from "@academorix/theming";
import { toEmailPalette, type EmailPalette } from "@academorix/theming/email";
import { describe, expect, it } from "vitest";

import { ACADEMORIX_BRAND, brandOf, FORCED_DARK_CONTRAST, TEXT_CONTRAST } from "../brand";
import { contrast, forcedDark, textOn } from "../contrast";
import { CHIP, DARK_HOOK } from "../dark-mode";
import { FRAME, FRAME_BREAKPOINT, FRAME_PAD, TITLE_SIZE } from "../frame";
import { ACADEMORIX_ICON } from "../layout";
import { emailCastUrl } from "../parts";
import {
  EMAIL_TEMPLATES,
  renderEmail,
  type Academy,
  type EmailTemplateName,
  type EmailTemplates,
} from "../../../index";
import { color, dark } from "../../tokens";

/*
 * Light and dark (apps/academorix/docs/src/internal/standards/emails.md "Light and dark"). Every template is rendered for a set of
 * academy colours and audited from the HTML that would be sent: both schemes declared, every
 * text colour readable on its ground in the light scheme, in the dark scheme and after a forced
 * dark mode (a model), and no colour set anywhere without a scheme hook.
 *
 * It also writes the review sheet, `assets/docs/generated/email-schemes.html`:
 *   UPDATE_EMAIL_SHEET=1 pnpm --filter @academorix/emails exec vitest run src/core/components/__tests__/schemes.test.tsx
 */

/** The academy colours every template is checked with. */
const BRAND_COLORS = {
  "purple (the 2026-11-11 report)": "#7c3aed",
  "dark purple": "#3b0a82",
  gold: "#e1af34",
  "white-ish": "#f7f7f2",
  "black-ish": "#111111",
  red: "#dc2626",
  green: "#16a34a",
} as const;

/**
 * A palette that trusts nothing: the brand colour for every ground and, deliberately, for the
 * text on it too. Whatever a palette says, the templates must still choose readable text.
 */
const hostile = (c: string): EmailPalette => ({
  band: c,
  bandForeground: c,
  keyline: c,
  accent: c,
  accentForeground: c,
  link: c,
});

const names = Object.keys(EMAIL_TEMPLATES) as EmailTemplateName[];
const preview = <K extends EmailTemplateName>(name: K) =>
  EMAIL_TEMPLATES[name].PreviewProps as EmailTemplates[K];

/** Account mail that takes the academy frame when the academy is known (spec 057 V.14). */
const ACCOUNT_FRAMED: EmailTemplateName[] = ["verify-email", "magic-link", "reset-password"];
const takesAcademy = (name: EmailTemplateName) =>
  ACCOUNT_FRAMED.includes(name) || "academy" in (preview(name) as object);

/** A crest with a transparent ground, as an academy would upload one. */
const CREST =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path d="M24 3l17 6v13c0 11-7 19-17 23C14 41 7 33 7 22V9z" fill="#1f2937"/><path d="M16 24l6 6 11-12" fill="none" stroke="#fff" stroke-width="4"/></svg>',
  );

function render(
  name: EmailTemplateName,
  palette: EmailPalette | null,
  locale: "en" | "ar" = "en",
  subtitle: string | null = null,
) {
  const p = preview(name) as { academy?: Academy | null };
  const academy: Academy | null =
    palette && takesAcademy(name)
      ? { name: "Oryx Academy", ...p.academy, logoUrl: CREST, palette, subtitle }
      : (p.academy ?? null);
  return renderEmail(name, { ...p, ...(takesAcademy(name) ? { academy } : {}), locale } as never);
}

// --- Reading the rendered HTML ---------------------------------------------------------------

interface El {
  tag: string;
  classes: string[];
  style: Record<string, string>;
  bgcolor: string | null;
}

function elements(html: string): El[] {
  const body = html.slice(html.indexOf("<body"));
  return [...body.matchAll(/<([a-z][a-z0-9]*)\b([^>]*)>/g)].map(([, tag, attrs]) => {
    const attr = (n: string) => new RegExp(`\\b${n}="([^"]*)"`).exec(attrs!)?.[1] ?? null;
    // Quoted font names carry `;` as part of `&quot;`: drop them before splitting declarations.
    const css = (attr("style") ?? "").replace(/&quot;[^&]*&quot;/g, "x");
    const style: Record<string, string> = {};
    for (const d of css.split(";")) {
      const i = d.indexOf(":");
      if (i > 0) style[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    }
    return {
      tag: tag!,
      classes: (attr("class") ?? "").split(/\s+/).filter(Boolean),
      style,
      bgcolor: attr("bgcolor"),
    };
  });
}

const HEX_IN = /#[0-9a-f]{6}\b/i;
const hexOf = (value: string | undefined) => HEX_IN.exec(value ?? "")?.[0].toLowerCase() ?? null;
const COLOUR_PROPS =
  /^(color|background|background-color|border(-(top|bottom|left|right))?(-color)?)$/;

/** The dark scheme: hook → declarations, from the `prefers-color-scheme: dark` block. */
function darkScheme(html: string): Map<string, Record<string, string>> {
  const block = /@media \(prefers-color-scheme: dark\) \{\n([\s\S]*?)\n\}\n/.exec(html)?.[1] ?? "";
  const rules = new Map<string, Record<string, string>>();
  for (const [, hook, body] of block.matchAll(/^\.([a-z-]+) \{ ([^}]*) \}$/gm)) {
    const decls: Record<string, string> = {};
    for (const d of body!.split(";")) {
      const i = d.indexOf(":");
      if (i > 0)
        decls[d.slice(0, i).trim()] = d
          .slice(i + 1)
          .replace("!important", "")
          .trim();
    }
    rules.set(hook!, decls);
  }
  return rules;
}

const withHook = (els: El[], hook: string) => els.filter((e) => e.classes.includes(hook));

/** Every check one rendered email must pass. Returns what failed, in words. */
function audit(html: string): string[] {
  const problems: string[] = [];
  const need = (ok: boolean, what: string) => {
    if (!ok) problems.push(what);
  };
  const atLeast = (ratio: number, min: number, what: string) =>
    need(ratio >= min, `${what}: ${ratio.toFixed(2)}:1, needs ${min}:1`);
  const els = elements(html);
  const scheme = darkScheme(html);
  const h = DARK_HOOK;

  // Both schemes are declared, three ways (two metas and the root rule).
  need(html.includes('<meta name="color-scheme" content="light dark"'), "color-scheme meta");
  need(
    html.includes('<meta name="supported-color-schemes" content="light dark"'),
    "supported-color-schemes meta",
  );
  need(html.includes(":root { color-scheme: light dark;"), "root color-scheme");
  need(!/light only/.test(html), "a light-only lock is back");

  // No colour without a hook: an unhooked colour is one the dark scheme cannot restyle.
  for (const e of els) {
    const coloured =
      e.bgcolor !== null ||
      Object.entries(e.style).some(([k, v]) => COLOUR_PROPS.test(k) && HEX_IN.test(v));
    need(
      !coloured || e.classes.some((c) => c.startsWith("ax-")),
      `<${e.tag}> sets a colour without a scheme hook: ${JSON.stringify(e.style)}`,
    );
  }
  // Every hook in use is known to the dark scheme, or is a locked image ground or the bars.
  const unstyled = new Set<string>([h.tile, h.bars]);
  for (const c of new Set(els.flatMap((e) => e.classes)))
    need(!c.startsWith("ax-") || scheme.has(c) || unstyled.has(c), `hook .${c} has no dark rule`);
  // Outlook.com and the Outlook apps get the same scheme through their own markers.
  for (const [hook, decls] of scheme) {
    const ground = Object.keys(decls).some((k) => k !== "color");
    if ("color" in decls)
      need(html.includes(`[data-ogsc] .${hook} {`), `no [data-ogsc] rule for .${hook}`);
    if (ground) need(html.includes(`[data-ogsb] .${hook} {`), `no [data-ogsb] rule for .${hook}`);
  }

  // Text never sits on a locked (gradient) ground; only images do.
  need(!html.includes("-webkit-text-fill-color"), "a text-fill-color override is back");
  for (const e of els) {
    const image = e.style["background-image"] ?? "";
    if (!/gradient/.test(image)) continue;
    // The bars are texture: a stripe with the surface showing round it.
    if (e.classes.includes(h.bars)) need(/transparent/.test(image), "the bars fill their box");
    else need(e.classes.includes(h.tile), `<${e.tag}> locks its ground but is not an image tile`);
  }
  need(!/margin[a-z-]*:\s*-/.test(html), "a negative margin is back");
  // Nothing is fetched but the academy's logo or Academorix's app icon.
  need(!/<img[^>]*bars/.test(html), "the bars are an image");

  // One surface (apps/academorix/docs/src/internal/standards/ui.md 5g.12 "Email"): no band, no card on a band, no inset box.
  need(!/ax-header|ax-card/.test(html), "a header band or an inner card is back");
  need(withHook(els, h.sheet).length === 1, "more than one sheet");
  // No dark block in the light scheme: a client that recolours mail turns it light (the Zoho
  // report, 26 Nov). Only the button (ink, or the academy's shade) and an image's tile may be dark.
  for (const e of els) {
    const ground = hexOf(e.style["background-color"]) ?? e.bgcolor?.toLowerCase() ?? null;
    if (!ground || e.classes.includes(h.cta) || e.classes.includes(h.tile)) continue;
    need(
      contrast(ground, "#000000") >= 10,
      `<${e.tag} class="${e.classes.join(" ")}"> is a dark block (${ground}) in the light scheme`,
    );
  }
  // The phone layout is the inline default: edge to edge, no gutter, corners or hairline round
  // the sheet; the desktop card comes from the media query, before the dark scheme.
  for (const e of [...withHook(els, h.page), ...withHook(els, h.sheet)]) {
    need(!e.style.border && !e.style["border-radius"], "the phone layout has a card");
    need(!e.style.padding || /^0(px)?$/.test(e.style.padding), "the phone layout has a gutter");
  }
  for (const e of withHook(els, FRAME.pad))
    need(
      new RegExp(`^\\d+px ${FRAME_PAD.phone}px \\d+px$`).test(e.style.padding ?? ""),
      `a row of the sheet is not padded ${FRAME_PAD.phone} px on a phone`,
    );
  const desktop = html.indexOf(`@media only screen and (min-width: ${FRAME_BREAKPOINT}px)`);
  need(desktop > 0, "no desktop card");
  need(desktop < html.indexOf("@media (prefers-color-scheme: dark)"), "the card wins over dark");
  need(html.includes('<meta name="viewport" content="width=device-width'), "viewport meta");
  for (const e of els.filter((x) => x.tag === "h1")) {
    need(e.classes.includes(FRAME.title), "a heading without the phone size");
    need(e.style["font-size"] === `${TITLE_SIZE.phone.size}px`, "the phone heading size");
  }
  // The header is one compact row: a mark no taller than 40 px.
  for (const e of els.filter((x) => x.tag === "img"))
    need(Number.parseInt(e.style.height ?? "40", 10) <= 40, "a mark taller than 40 px");

  // A brand ground and the text on it, in the three situations.
  const pair = (what: string, ground: string | null, text: string | null, derived = true) => {
    if (!ground || !text) return need(false, `${what}: colour missing`);
    atLeast(contrast(text, ground), TEXT_CONTRAST, `${what}, light`);
    // Academorix's own band is night with chalk (the brand kit's white), not an academy colour.
    const own = ground === color.night && text === color.chalk;
    if (derived && !own)
      need(text === textOn(ground), `${what}: ${text} is not picked from ${ground}`);
    atLeast(
      contrast(forcedDark(text), forcedDark(ground)),
      FORCED_DARK_CONTRAST,
      `${what}, forced dark (model)`,
    );
  };
  const darkPair = (what: string, hookGround: string, hookText: string) => {
    const ground = hexOf(scheme.get(hookGround)?.["background-color"]);
    const text = hexOf(scheme.get(hookText)?.color);
    if (!ground || !text) return need(false, `${what}, dark: rule missing`);
    atLeast(contrast(text, ground), TEXT_CONTRAST, `${what}, dark`);
  };

  for (const b of withHook(els, h.cta)) {
    const fill = hexOf(b.style["background-color"]);
    // The Academorix button: ink with the brand kit's white (chalk) label, AA in light and after
    // a forced dark mode too (ACA-2432: a lime fill was washed out there).
    const own = fill === ACADEMORIX_BRAND.accent;
    const label = hexOf(b.style.color)!;
    if (own) {
      atLeast(contrast(label, fill!), TEXT_CONTRAST, "Academorix button label");
      atLeast(
        contrast(forcedDark(label), forcedDark(fill!)),
        TEXT_CONTRAST,
        "Academorix button label, forced dark (model)",
      );
    } else pair("button label", fill, label);
    darkPair("button label", h.cta, h.cta);
  }

  // Links and copy on the sheet and on the page ground, light then dark.
  const lightGrounds = [color.surface, color.paper, color.surfaceSecondary];
  const darkGrounds = [dark.surface, color.night, dark.surfaceSecondary, dark.surfaceTertiary];
  for (const hook of [h.link, h.text, h.muted]) {
    for (const e of withHook(els, hook)) {
      const c = hexOf(e.style.color);
      if (!c) continue; // a hairline cell that also carries a text hook
      for (const g of lightGrounds) atLeast(contrast(c, g), TEXT_CONTRAST, `.${hook} on ${g}`);
      // The header name, the copy, the footer and the links all sit on the one surface: they
      // must survive a client's own lightness flip with it (the forced-dark model). Copy also
      // sits on the note box; links are held to the surface (`linkColors`).
      for (const g of hook === h.link ? [color.surface] : lightGrounds)
        atLeast(
          contrast(forcedDark(c), forcedDark(g)),
          FORCED_DARK_CONTRAST,
          `.${hook} on ${g}, forced dark (model)`,
        );
    }
    const d = hexOf(scheme.get(hook)?.color);
    if (!d) need(false, `.${hook} has no dark colour`);
    else
      for (const g of darkGrounds) atLeast(contrast(d, g), TEXT_CONTRAST, `.${hook} dark on ${g}`);
  }
  for (const chip of Object.values(CHIP)) {
    for (const e of withHook(els, chip.hook))
      pair(`chip .${chip.hook}`, hexOf(e.style["background-color"]), hexOf(e.style.color), false);
    darkPair(`chip .${chip.hook}`, chip.hook, chip.hook);
  }

  // The sender's soft pair (kicker pill, step numbers, initials) and the signature's mark.
  for (const e of withHook(els, h.soft))
    pair("soft pair", hexOf(e.style["background-color"]), hexOf(e.style.color), false);
  darkPair("soft pair", h.soft, h.soft);
  for (const e of withHook(els, h.mark))
    atLeast(contrast(hexOf(e.style.color)!, color.surface), TEXT_CONTRAST, "signature mark");
  const mark = hexOf(scheme.get(h.mark)?.color);
  if (mark) atLeast(contrast(mark, dark.surface), TEXT_CONTRAST, "signature mark, dark");

  // Gmail drops a style block that grows past a few thousand characters.
  const styleSheet = /<style>(:root[\s\S]*?)<\/style>/.exec(html)?.[1] ?? "";
  need(
    styleSheet.length > 0 && styleSheet.length < 8000,
    `style sheet is ${styleSheet.length} characters`,
  );
  return problems;
}

describe("light and dark, every template", () => {
  for (const name of names) {
    it(`${name}: Academorix's own colours`, async () => {
      expect(audit((await render(name, null)).html)).toEqual([]);
      expect(audit((await render(name, null, "ar")).html)).toEqual([]);
    });
    if (!takesAcademy(name)) continue;
    for (const [label, hex] of Object.entries(BRAND_COLORS)) {
      it(`${name}: an academy in ${label} ${hex}`, async () => {
        const { html } = await render(name, hostile(hex));
        expect(audit(html)).toEqual([]);
        // Nothing in an academy's email wears Academorix's lime or green chip.
        expect(html).not.toContain(`class="${CHIP.neutral.hook}"`);
        expect(html).not.toContain(`class="${CHIP.success.hook}"`);
      });
    }
  }
});

describe("the brand derivation", () => {
  it("never takes a palette's word for the text on a ground", () => {
    for (const hex of Object.values(BRAND_COLORS)) {
      const b = brandOf(hostile(hex));
      for (const s of [b, b.dark]) {
        expect(s.bandForeground).toBe(textOn(s.band));
        expect(s.accentForeground).toBe(textOn(s.accent));
        expect(contrast(s.bandForeground, s.band)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
        expect(contrast(s.accentForeground, s.accent)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
      }
      expect(contrast(b.link, color.surface)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
      expect(contrast(b.dark.link, dark.surface)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
      // Lighter in dark, darker in light: the same hue on both sheets.
      expect(contrast(b.dark.link, "#000000")).toBeGreaterThan(contrast(b.link, "#000000"));
    }
  });

  it("keeps an academy colour that already works, and shades one that does not", () => {
    // A deep colour is used as given.
    expect(brandOf(hostile("#3b0a82")).accent).toBe("#3b0a82");
    // The reported purple: white on it reads today, but not after a forced dark mode.
    expect(contrast(forcedDark("#ffffff"), forcedDark("#7c3aed"))).toBeLessThan(
      FORCED_DARK_CONTRAST,
    );
    expect(brandOf(hostile("#7c3aed")).accent).not.toBe("#7c3aed");
  });

  it("outlines a button whose fill is too close to the sheet", () => {
    const pale = brandOf(hostile("#f7f7f2"));
    expect(pale.accentBorder).toBe(pale.accentForeground);
    const deep = brandOf(hostile("#111111"));
    expect(deep.accentBorder).toBe(deep.accent);
    expect(deep.dark.accentBorder).toBe(deep.dark.link);
  });

  it("without a palette, or with values that are not plain hex, stays Academorix", () => {
    expect(brandOf(null)).toBe(ACADEMORIX_BRAND);
    const junk = brandOf({ ...hostile("#16a34a"), accent: "red;}</style><script>" });
    expect(junk.accent).toBe(ACADEMORIX_BRAND.accent);
    expect(junk.accentForeground).toBe(ACADEMORIX_BRAND.accentForeground);
    expect(junk.accentBorder).toBe(color.volt);
  });
});

describe("images keep a ground no client can recolour", () => {
  it("the academy logo sits on a locked tile: white for a light-ground logo, night for a dark-ground one", async () => {
    const base = preview("staff-invite");
    const palette = hostile("#7c3aed");
    const tile = (html: string, src: string) =>
      new RegExp(`class="${DARK_HOOK.tile}"[^>]*src="${src}"[^>]*>`).exec(html)?.[0] ?? "";
    const light = await renderEmail("staff-invite", {
      ...base,
      academy: { name: "Elite", logoUrl: "https://x/l.png", palette },
    });
    expect(tile(light.html, "https://x/l.png")).toContain("linear-gradient(#ffffff, #ffffff)");
    const onDark = await renderEmail("staff-invite", {
      ...base,
      academy: { name: "Elite", logoUrl: "https://x/d.png", logoOn: "dark", palette },
    });
    expect(tile(onDark.html, "https://x/d.png")).toContain(
      `linear-gradient(${color.night}, ${color.night})`,
    );
  });

  it("the Academorix mark is the app icon, an opaque image on no ground of its own", async () => {
    for (const locale of ["en", "ar"] as const) {
      const { html } = await render("reset-password", null, locale);
      const icon = new RegExp(`<img[^>]*src="${ACADEMORIX_ICON}"[^>]*>`).exec(html)?.[0] ?? "";
      expect(icon).toContain('width="40"');
      expect(icon).not.toMatch(/background/);
      // No band: nothing night is drawn behind it, locked or not.
      expect(html).not.toContain(`linear-gradient(${color.night}, ${color.night})`);
      expect(html).not.toMatch(new RegExp(`background-color:${color.night}`));
    }
  });
});

describe("the design", () => {
  const purple = hostile("#7c3aed");

  it("one surface holds the header, the message and the footer", async () => {
    for (const palette of [purple, null]) {
      const { html } = await render(palette ? "staff-invite" : "operator-sign-in", palette);
      const surface = html.indexOf(`class="${DARK_HOOK.sheet} ${FRAME.sheet}"`);
      const bars = html.indexOf(`class="${DARK_HOOK.bars}"`);
      const heading = html.indexOf("<h1");
      const footer = html.indexOf(`class="${DARK_HOOK.rule} ${FRAME.pad}"`);
      expect(surface).toBeGreaterThan(0);
      expect(surface < bars && bars < heading && heading < footer).toBe(true);
      // The footer's hairline is the only line between the parts; no second sheet or card.
      expect(html.split(`class="${DARK_HOOK.sheet}`)).toHaveLength(2);
      expect(html).not.toMatch(/margin[a-z-]*:\s*-/);
    }
  });

  it("on a desktop it is one centred card; on a phone the same surface runs edge to edge", async () => {
    const { html } = await render("staff-invite", purple);
    const css = /<style>(:root[\s\S]*?)<\/style>/.exec(html)![1]!;
    const card = css.slice(0, css.indexOf("@media (prefers-color-scheme: dark)"));
    expect(card).toContain(`.${FRAME.sheet} { border: 1px solid ${color.border} !important;`);
    expect(card).toContain(`.${FRAME.page} { padding: 32px 16px !important; }`);
    expect(card).toContain(`.${FRAME.title} { font-size: ${TITLE_SIZE.desktop.size}px !important;`);
    expect(html).toMatch(/max-width:600px/);
    // The page ground under a phone is the surface; paper only round the desktop card.
    expect(css).toContain(`body { background-color: ${color.surface}; }`);
    expect(card).toContain(`body, .${FRAME.page} { background-color: ${color.paper} !important; }`);
  });

  it("the bars are CSS in the sender's colour, lean forward and mirror for Arabic", async () => {
    const en = (await render("staff-invite", purple)).html;
    const ar = (await render("staff-invite", purple, "ar")).html;
    const bars = (html: string) => html.match(new RegExp(`class="${DARK_HOOK.bars}"`, "g"));
    expect(bars(en)).toHaveLength(4);
    expect(bars(ar)).toHaveLength(4);
    expect(en).toContain("linear-gradient(102deg, transparent");
    expect(ar).toContain("linear-gradient(78deg, transparent");
    // The academy's link shade (it reads on white), volt for Academorix.
    expect(en).toContain(`${brandOf(purple).link} `);
    expect((await render("reset-password", null)).html).toMatch(
      new RegExp(`transparent [\\d.]+px, ${color.volt} `),
    );
  });

  it("the header carries the crest, the name and a second line only when there is one", async () => {
    const header = (html: string) =>
      html.slice(html.indexOf(`class="${DARK_HOOK.sheet}`), html.indexOf("<h1"));
    const without = header((await render("staff-invite", purple)).html);
    expect(without).toContain(">Elite Sports Academy</p>");
    expect(without).toContain(`class="${DARK_HOOK.tile}"`);
    expect(without.match(/<p /g)).toHaveLength(2); // the name, then the kicker
    const withLine = header((await render("staff-invite", purple, "en", "Dubai")).html);
    expect(withLine).toContain(">Dubai</p>");
    expect(withLine.match(/<p /g)).toHaveLength(3);
    // Academorix's own header: the app icon and the name.
    const own = header((await render("operator-sign-in", null)).html);
    expect(own).toContain(ACADEMORIX_ICON);
    expect(own).toContain(">Academorix</p>");
  });

  it("the button fallback is one small line: the host and path, not the button again", async () => {
    for (const locale of ["en", "ar", "ru"] as const) {
      const { html } = await renderEmail("operator-sign-in", {
        url: "https://ops.academorix.com/sign-in/link#t=secret",
        code: "123456",
        locale,
      });
      expect(html).toMatch(/dir="ltr"[^>]*>ops\.academorix\.com\/sign-in\/link<\/a>/);
      expect(html).not.toContain(">https://");
      expect(html).not.toMatch(/>[^<]*t=secret/);
    }
  });

  it("the signature is one line: the academy, then Academorix as its mark", async () => {
    const en = await render("staff-invite", purple);
    expect(en.text).toContain("Sent for Elite Sports Academy by ACADEMORIX");
    expect(en.html).toContain(`class="${DARK_HOOK.mark}"`);
    expect(en.html).not.toContain("Powered by");
    expect(en.html).not.toContain("wordmark-en-light");
    const ar = await render("staff-invite", purple, "ar");
    expect(ar.text).toContain("أكاديموريكس");
    expect(ar.html).not.toContain("Sent for");
    // Academorix's own mail has no academy to sign for.
    expect((await render("reset-password", null)).text).not.toContain("Sent for");
  });

  it("the heading is the bold italic display style, upright in Arabic", async () => {
    const h1 = (html: string) => /<h1[^>]*>/.exec(html)![0];
    expect(h1((await render("staff-invite", purple)).html)).toMatch(
      /font-weight:800.*font-style:italic/,
    );
    expect(h1((await render("staff-invite", purple, "ar")).html)).toContain("font-style:normal");
  });

  it("the button is one full-width block", async () => {
    for (const name of names) {
      const { html } = await render(name, null);
      for (const [tag] of html.matchAll(/<a class="ax-cta"[^>]*>/g))
        expect(tag, name).toMatch(/display:block.*text-align:center/);
    }
  });

  it("the three invites say what happens next; the staff invite shows who invited", async () => {
    const steps = (html: string) =>
      [...html.matchAll(new RegExp(`<div class="${DARK_HOOK.soft}"[^>]*>(\\d)</div>`, "g"))].map(
        (m) => m[1],
      );
    expect(steps((await render("staff-invite", purple)).html)).toEqual(["1", "2", "3"]);
    expect(steps((await render("family-invite", purple)).html)).toEqual(["1", "2", "3"]);
    expect(steps((await render("academy-invite", null)).html)).toEqual(["1", "2"]);
    expect(steps((await render("payment-due", purple)).html)).toEqual([]);

    const staff = await render("staff-invite", purple);
    // The inviter is a person: their cast head (PNG, by public id), never initials.
    expect(staff.html).toContain(`src="${emailCastUrl("usr_preview_reem")}"`);
    expect(staff.html).toContain('alt="Reem Aziz"');
    expect(staff.html).not.toContain(">RA</div>");
    expect(staff.html).toContain("Invited you");
    // No real name, no who row: the sentence says "Someone at <academy>" instead.
    const unnamed = await renderEmail("staff-invite", {
      ...preview("staff-invite"),
      inviterName: "akouta66+oryxtest",
    });
    expect(unnamed.html).not.toContain("Invited you<");
    // No public id: the name and the line, no head and no letters in its place.
    const noId = await renderEmail("staff-invite", {
      ...preview("staff-invite"),
      inviterId: null,
    });
    expect(noId.html).toContain("Invited you");
    expect(noId.html).not.toContain("/cast/email/");
    expect(noId.html).not.toContain(">RA</div>");
    expect(emailCastUrl("usr_preview_reem")).toMatch(
      /^https:\/\/academorix\.com\/cast\/email\/char-[a-z]+\.png$/,
    );
  });

  it("payment and session mail keep their facts in one summary block", async () => {
    for (const name of [
      "payment-due",
      "payment-failed",
      "payment-receipt",
      "session-change",
    ] as const) {
      const { html } = await render(name, purple);
      // One quiet box (the note ground) holding ruled label and value rows.
      expect(html, name).toMatch(
        new RegExp(
          `class="${DARK_HOOK.note}"[\\s\\S]*?class="${DARK_HOOK.rule} ${DARK_HOOK.muted}"`,
        ),
      );
    }
  });
});

// --- The review sheet ------------------------------------------------------------------------

const SHEET = fileURLToPath(
  new URL("../../../../assets/docs/generated/email-schemes.html", import.meta.url),
);
/** From the sheet to the images the landing serves (so the sheet works offline). */
const LOCAL_PUBLIC = "../../../../../../apps/academorix/landing/public";

const defs = {
  fonts: defineFonts({
    baseline: { sans: "a", display: "b", arabic: "c", arabicDisplay: "d" },
    fonts: [],
  }),
  presets: definePresets([]),
};

async function sheet(): Promise<string> {
  // Purple: the palette the theming package really gives an academy with this primary.
  const purple = toEmailPalette(
    computeTheme({ ...EMPTY_TENANT_THEME, primary: "#7c3aed" }, null, defs),
    "oklch(0.145 0.006 125)",
  )!;
  const brands: [string, EmailPalette][] = [
    ["Purple #7C3AED", purple],
    ["Gold #E1AF34", hostile("#e1af34")],
  ];
  const docs: { template: string; brand: string; html: string }[] = [];
  const add = async (
    name: EmailTemplateName,
    brand: string,
    palette: EmailPalette | null,
    locale: "en" | "ar" = "en",
  ) =>
    docs.push({
      template: locale === "ar" ? `${name} (Arabic)` : name,
      brand,
      // A sample second line in the header, to show the slot (no service fills it yet).
      html: (await render(name, palette, locale, locale === "ar" ? "دبي" : "Dubai")).html
        .replaceAll("https://academorix.com/brand/email", `${LOCAL_PUBLIC}/brand/email`)
        .replaceAll(ACADEMORIX_ICON, `${LOCAL_PUBLIC}/apple-touch-icon.png`),
    });
  for (const name of names) {
    if (takesAcademy(name)) for (const [label, palette] of brands) await add(name, label, palette);
    if (!takesAcademy(name) || ACCOUNT_FRAMED.includes(name)) await add(name, "Academorix", null);
  }
  for (const name of ["staff-invite", "family-invite", "payment-due"] as const)
    await add(name, "Purple #7C3AED", purple, "ar");
  await add("reset-password", "Academorix", null, "ar");
  const data = JSON.stringify(docs).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Academorix emails in light and dark</title>
<style>
body{margin:0;font:14px/1.5 Barlow,system-ui,sans-serif;background:#eef0ea;color:#151711}
header{padding:24px 32px;max-width:110ch}
h1{margin:0 0 8px;font-size:22px}
h2{margin:0;padding:20px 32px 8px;font-size:16px}
h2 small{font-weight:400;opacity:.7;margin-inline-start:8px}
p{margin:0 0 8px}
.row{display:flex;gap:16px;padding:0 32px 24px;overflow-x:auto}
figure{margin:0;flex:0 0 auto}
figcaption{font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;padding:0 0 6px;opacity:.75}
iframe{display:block;height:640px;border:1px solid #c9ccc4;border-radius:6px;background:#fff}
</style>
</head>
<body>
<header>
<h1>Academorix emails in light and dark</h1>
<p>Generated from <code>@academorix/emails</code> by <code>src/core/components/__tests__/schemes.test.tsx</code>. Do not edit by hand. Regenerate with <code>UPDATE_EMAIL_SHEET=1 pnpm --filter @academorix/emails exec vitest run src/core/components/__tests__/schemes.test.tsx</code>.</p>
<p>Every template with its sample data. Academy templates are shown for two academy colours (purple is the palette the theming package gives a #7C3AED academy; gold is the raw colour, to show a light brand colour), Academorix's own mail in Academorix's colours, and the three account mails that take either frame in both.</p>
<p><strong>Phone</strong> is the light scheme at 375 px: one surface edge to edge, the layout every client gets without media queries. The other columns are 620 px wide, where the message is one centred card.</p>
<p><strong>Light</strong> and <strong>Dark</strong> are the two schemes the email declares, as a client that honours them shows them. <strong>Forced dark (simulation)</strong> is the light scheme after a model of a client that recolours an email itself: it flips the lightness of every colour and leaves images and locked image tiles alone. It is a simulation in this browser, not a rendering by Gmail, Outlook, Zoho or any other client; see apps/academorix/docs/src/internal/standards/emails.md for what has not been tested in a real client.</p>
</header>
<main id="sheet"></main>
<script type="application/json" id="docs">${data}</script>
<script>
const docs = JSON.parse(document.getElementById("docs").textContent);
// The same model as forcedDark() in src/core/components/contrast.ts: flip the HSL lightness.
function flip(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const out = (v) => Math.round(Math.min(255, Math.max(0, v * 255))).toString(16).padStart(2, "0");
  if (d === 0) return "#" + out(1 - l).repeat(3);
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) / 6 : max === g ? ((b - r) / d + 2) / 6 : ((r - g) / d + 4) / 6;
  const l2 = 1 - l, a = s * Math.min(l2, 1 - l2);
  const ch = (n) => { const k = (n + h * 12) % 12; return l2 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return "#" + out(ch(0)) + out(ch(8)) + out(ch(4));
}
const flipColours = (s) => s.replace(/#[0-9a-fA-F]{6}\\b/g, flip);
const DARK = "@media (prefers-color-scheme: dark)";
const variants = {
  "Phone, light": (html) => html.replace(DARK, "@media not all"),
  "Light": (html) => html.replace(DARK, "@media not all"),
  "Dark": (html) => html.replace(DARK, "@media all"),
  "Forced dark (simulation)": (html) =>
    html
      .replace(DARK, "@media not all")
      .replace(/body \\{ background-color: (#[0-9a-f]{6})/, (m, c) => m.replace(c, flip(c)))
      // The desktop card's paper ground and hairline are colours too: the client flips them.
      .replace(/@media only screen[^{]*\\{[\\s\\S]*?\\n\\}/, flipColours)
      .replace(/ (style|bgcolor)="([^"]*)"/g, (m, attr, value) =>
        " " + attr + '="' + value.split(/(background-image:[^;]*)/).map((part, i) => (i % 2 ? part : flipColours(part))).join("") + '"'),
};
const main = document.getElementById("sheet");
const pending = new Map();
const io = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting || !pending.has(e.target)) continue;
    const frame = e.target;
    frame.srcdoc = pending.get(frame);
    pending.delete(frame);
    io.unobserve(frame);
    frame.addEventListener("load", () => {
      try { frame.style.height = frame.contentDocument.documentElement.scrollHeight + "px"; } catch {}
    });
  }
}, { rootMargin: "600px" });
for (const doc of docs) {
  const title = document.createElement("h2");
  title.textContent = doc.template;
  const brand = document.createElement("small");
  brand.textContent = doc.brand;
  title.append(brand);
  const row = document.createElement("div");
  row.className = "row";
  for (const [label, make] of Object.entries(variants)) {
    const figure = document.createElement("figure");
    const caption = document.createElement("figcaption");
    caption.textContent = label;
    const frame = document.createElement("iframe");
    frame.title = doc.template + ", " + doc.brand + ", " + label;
    frame.style.width = label.startsWith("Phone") ? "375px" : "620px";
    frame.setAttribute("sandbox", "allow-same-origin");
    pending.set(frame, make(doc.html));
    io.observe(frame);
    figure.append(caption, frame);
    row.append(figure);
  }
  main.append(title, row);
}
</script>
</body>
</html>
`;
}

describe("the review sheet", () => {
  it("assets/docs/generated/email-schemes.html is current", async () => {
    const want = await sheet();
    if (process.env.UPDATE_EMAIL_SHEET === "1") {
      mkdirSync(dirname(SHEET), { recursive: true });
      writeFileSync(SHEET, want);
    }
    expect(
      existsSync(SHEET) && readFileSync(SHEET, "utf8") === want,
      "the sheet is stale: rerun with UPDATE_EMAIL_SHEET=1 (see the top of this file)",
    ).toBe(true);
  });
});
