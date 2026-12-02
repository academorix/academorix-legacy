import { preload } from "react-dom";

import type { Locale } from "@/src/functions/i18n/locale.function";

import barlow400 from "@fontsource/barlow/files/barlow-latin-400-normal.woff2";
import barlow500 from "@fontsource/barlow/files/barlow-latin-500-normal.woff2";
import barlow600 from "@fontsource/barlow/files/barlow-latin-600-normal.woff2";
import barlow700 from "@fontsource/barlow/files/barlow-latin-700-normal.woff2";
import condensed800i from "@fontsource/barlow-condensed/files/barlow-condensed-latin-800-italic.woff2";
import condensed900i from "@fontsource/barlow-condensed/files/barlow-condensed-latin-900-italic.woff2";
import changa800 from "@fontsource/changa/files/changa-arabic-800-normal.woff2";
import geist500 from "@fontsource/geist/files/geist-latin-500-normal.woff2";
import geist700 from "@fontsource/geist/files/geist-latin-700-normal.woff2";
import geistMono400 from "@fontsource/geist-mono/files/geist-mono-latin-400-normal.woff2";
import tajawal400 from "@fontsource/tajawal/files/tajawal-arabic-400-normal.woff2";
import tajawal700 from "@fontsource/tajawal/files/tajawal-arabic-700-normal.woff2";

import { GeistPreload } from "./geist-preload";

/** A bundled font file's URL (the asset import gives a string or `{ src }`). */
const url = (f: string | { src: string }) => (typeof f === "string" ? f : f.src);

/**
 * The locales whose first screen is not drawn in the Latin Barlow faces: Arabic has its own
 * display + text faces, and the Indic, Persian, Urdu and Chinese pages draw their script with the
 * system / script fonts, so the Latin Barlow preloads would be bytes the first screen never uses.
 */
const NON_LATIN: readonly Locale[] = ["hi", "ur", "bn", "ml", "fa", "zh-hans"];

/**
 * Preloads the faces the first screen draws (headline + body), so the browser has them before
 * its first paint and the headline does not reflow when a late font swaps in (CLS). Latin faces
 * for en, ru (its display line stays Latin), fil, fr, es, pt-br, de and tr: the six Barlow files on
 * every page, plus the Geist 500, 700 and Mono 400 files only on the routes listed in
 * `GEIST_ROUTES` (`geist-preload.tsx`), whose hero frame draws its captions, labels and figures in
 * them; the Arabic display + text faces on /ar; nothing for the other scripts (hi, ur, bn, ml, fa,
 * zh-hans). The rest still load on demand.
 */
export function FontPreload({ locale }: { locale: Locale }) {
  if (NON_LATIN.includes(locale)) return null;
  const files =
    locale === "ar"
      ? [tajawal400, tajawal700, changa800]
      : [condensed900i, condensed800i, barlow400, barlow500, barlow600, barlow700];
  for (const f of files) {
    preload(url(f), { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }
  if (locale === "ar") return null;
  return <GeistPreload files={[geist500, geist700, geistMono400].map(url)} />;
}
