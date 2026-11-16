import { preload } from "react-dom";

import type { Locale } from "@/lib/i18n/locale";

import barlow400 from "@fontsource/barlow/files/barlow-latin-400-normal.woff2";
import barlow500 from "@fontsource/barlow/files/barlow-latin-500-normal.woff2";
import barlow600 from "@fontsource/barlow/files/barlow-latin-600-normal.woff2";
import barlow700 from "@fontsource/barlow/files/barlow-latin-700-normal.woff2";
import condensed800i from "@fontsource/barlow-condensed/files/barlow-condensed-latin-800-italic.woff2";
import condensed900i from "@fontsource/barlow-condensed/files/barlow-condensed-latin-900-italic.woff2";
import changa800 from "@fontsource/changa/files/changa-arabic-800-normal.woff2";
import tajawal400 from "@fontsource/tajawal/files/tajawal-arabic-400-normal.woff2";
import tajawal700 from "@fontsource/tajawal/files/tajawal-arabic-700-normal.woff2";

/** A bundled font file's URL (the asset import gives a string or `{ src }`). */
const url = (f: string | { src: string }) => (typeof f === "string" ? f : f.src);

/**
 * Preloads the faces the first screen draws (headline + body), so the browser has them before
 * its first paint and the headline does not reflow when a late font swaps in (CLS). Latin faces
 * for en / ru; the Arabic display + text faces on /ar. The rest still load on demand.
 */
export function FontPreload({ locale }: { locale: Locale }) {
  const files =
    locale === "ar"
      ? [tajawal400, tajawal700, changa800]
      : [condensed900i, condensed800i, barlow400, barlow500, barlow600, barlow700];
  for (const f of files) {
    preload(url(f), { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }
  return null;
}
