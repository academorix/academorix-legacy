import { color } from "../tokens";
import { ACADEMORIX_BRAND, type EmailBrand } from "./brand";

/*
 * Dark-mode hardening. Every Academorix email is light-only (see Layout). Clients that honour
 * `color-scheme` leave it alone; Outlook (iOS / Android / Outlook.com, and new Outlook for
 * Windows) ignores it and recolours instead — it flags the elements it rewrote with
 * `data-ogsc` (foreground) / `data-ogsb` (background) on an ancestor, which these selectors
 * catch to put the brand colours back. The inline styles stay the source of truth; this sheet
 * only re-asserts them where a client rewrote them. Classes are stable hooks, not styling.
 *
 * #13 (Zoho / Gmail-style recolouring, which ignores both the meta and these selectors): such
 * clients rewrite text colour and `background-color` but keep a `background-image`, so a text
 * colour and its ground must be rewritten together or kept together:
 *   - the button has no gradient ground, so its label and fill are recoloured as a pair;
 *   - the header band keeps its gradient (the logo needs that ground) and its label carries
 *     `-webkit-text-fill-color` too, which these clients leave alone;
 *   - the "Powered by" wordmark sits on its own paper chip (gradient ground), so a darkened
 *     footer never puts the dark-ink wordmark on dark.
 */

/** Hooks the overrides below target (kept on the elements as `className`). */
export const DARK_HOOK = {
  header: "ax-header",
  headerText: "ax-header-text",
  cta: "ax-cta",
  ctaDanger: "ax-cta-danger",
  link: "ax-link",
} as const;

const { header, headerText, cta, ctaDanger, link } = DARK_HOOK;

/**
 * The `<style>` body for `<Head>`: color-scheme lock + Outlook / prefers-color-scheme overrides,
 * in the sender's colours (#65: an academy's band, button and links; else Academorix's). Brand
 * values are plain hex (`brandOf` drops anything else), so nothing here can close the sheet.
 */
export function darkModeCss(b: EmailBrand = ACADEMORIX_BRAND): string {
  return [
    ":root { color-scheme: light only; supported-color-schemes: light only; }",
    // Outlook apps / Outlook.com (data-ogsc = text was recoloured, data-ogsb = background was).
    `[data-ogsb] .${header} { background-color: ${b.band} !important; background-image: linear-gradient(${b.band}, ${b.band}) !important; }`,
    `[data-ogsc] .${headerText} { color: ${b.bandForeground} !important; }`,
    `[data-ogsb] .${cta} { background-color: ${b.accent} !important; background-image: linear-gradient(${b.accent}, ${b.accent}) !important; }`,
    `[data-ogsc] .${cta} { color: ${b.accentForeground} !important; border-color: ${b.accentBorder} !important; }`,
    `[data-ogsb] .${ctaDanger} { background-color: ${color.danger} !important; background-image: linear-gradient(${color.danger}, ${color.danger}) !important; }`,
    `[data-ogsc] .${ctaDanger} { color: #ffffff !important; border-color: ${color.danger} !important; }`,
    `[data-ogsc] .${link} { color: ${b.link} !important; }`,
    // Clients that apply their own dark stylesheet through the media query (Apple Mail when the
    // meta is ignored, some webmail): keep the brand surfaces.
    `@media (prefers-color-scheme: dark) { .${header} { background-color: ${b.band} !important; } .${headerText} { color: ${b.bandForeground} !important; } .${cta} { background-color: ${b.accent} !important; color: ${b.accentForeground} !important; } .${ctaDanger} { background-color: ${color.danger} !important; color: #ffffff !important; } }`,
  ].join("\n");
}

/** The Academorix sheet (no academy palette). */
export const DARK_MODE_CSS = darkModeCss();

/**
 * Inline background for a brand surface: a same-colour gradient on top of the solid colour.
 * Outlook's dark mode rewrites `background-color` but leaves `background-image` alone, so the
 * gradient keeps the colour where the attribute selectors above don't reach (Outlook for Windows).
 */
export const solidBackground = (hex: string) =>
  ({ backgroundColor: hex, backgroundImage: `linear-gradient(${hex}, ${hex})` }) as const;
