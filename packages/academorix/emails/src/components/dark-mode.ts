import { color } from "../tokens";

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

/** The `<style>` body for `<Head>`: color-scheme lock + Outlook / prefers-color-scheme overrides. */
export const DARK_MODE_CSS = [
  ":root { color-scheme: light only; supported-color-schemes: light only; }",
  // Outlook apps / Outlook.com (data-ogsc = text was recoloured, data-ogsb = background was).
  `[data-ogsb] .${header} { background-color: ${color.night} !important; background-image: linear-gradient(${color.night}, ${color.night}) !important; }`,
  `[data-ogsc] .${headerText} { color: ${color.chalk} !important; }`,
  `[data-ogsb] .${cta} { background-color: ${color.volt} !important; background-image: linear-gradient(${color.volt}, ${color.volt}) !important; }`,
  `[data-ogsc] .${cta} { color: ${color.graphite} !important; border-color: ${color.graphite} !important; }`,
  `[data-ogsb] .${ctaDanger} { background-color: ${color.danger} !important; background-image: linear-gradient(${color.danger}, ${color.danger}) !important; }`,
  `[data-ogsc] .${ctaDanger} { color: #ffffff !important; border-color: ${color.danger} !important; }`,
  `[data-ogsc] .${link} { color: ${color.volt700} !important; }`,
  // Clients that apply their own dark stylesheet through the media query (Apple Mail when the
  // meta is ignored, some webmail): keep the brand surfaces.
  `@media (prefers-color-scheme: dark) { .${header} { background-color: ${color.night} !important; } .${headerText} { color: ${color.chalk} !important; } .${cta} { background-color: ${color.volt} !important; color: ${color.graphite} !important; } .${ctaDanger} { background-color: ${color.danger} !important; color: #ffffff !important; } }`,
].join("\n");

/**
 * Inline background for a brand surface: a same-colour gradient on top of the solid colour.
 * Outlook's dark mode rewrites `background-color` but leaves `background-image` alone, so the
 * gradient keeps the colour where the attribute selectors above don't reach (Outlook for Windows).
 */
export const solidBackground = (hex: string) =>
  ({ backgroundColor: hex, backgroundImage: `linear-gradient(${hex}, ${hex})` }) as const;
