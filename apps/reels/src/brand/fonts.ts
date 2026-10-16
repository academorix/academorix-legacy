/**
 * Figentra file contract:
 * Purpose: load the kit's OFL web fonts (Barlow, Barlow Condensed, Geist, Changa, Tajawal, …) from public/brand/fonts and
 *          block rendering until every face is ready. Never loads a font from the network.
 * Scope: apps/reels brand layer.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { loadFont } from "@remotion/fonts";
import { continueRender, delayRender, staticFile } from "remotion";
import { FONT_FACES } from "./fonts.generated";

let loading: Promise<void> | undefined;

/**
 * Loads every brand face once and holds the render (delayRender) until they are in `document.fonts`.
 * Throws (fails the render) if a font file is missing — a fallback face would ship off-brand frames.
 */
export function loadBrandFonts(): Promise<void> {
  if (loading) return loading;
  const handle = delayRender("Loading brand fonts");
  loading = Promise.all(
    FONT_FACES.map((f) =>
      loadFont({
        family: f.family,
        url: staticFile(f.url),
        weight: f.weight,
        style: f.style,
        unicodeRange: f.unicodeRange,
        display: "block",
      }),
    ),
  ).then(() => continueRender(handle));
  return loading;
}
