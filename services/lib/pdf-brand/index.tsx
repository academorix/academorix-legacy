import { G, Path, Polygon, Svg, type FontFace } from "@academorix/pdf";

import { FONT_DATA } from "./font-data";
import { WORDMARKS } from "./logo-data";

/*
 * The Academorix brand kit as PDF building blocks, shared by every service that renders a
 * document (commerce invoice, documents' signed form): colours, the embedded font faces and their
 * per-language stacks, and the outlined wordmark. Services render their own pages from these;
 * nothing here knows a document type. `font-data.ts` / `logo-data.ts` are generated from the kit
 * (`gen-assets.py`, OFL in `OFL.md`) and are never hand-edited.
 */

export type PdfLang = "en" | "ar";

// sRGB renderings of the kit's oklch tokens (a PDF has no oklch).
export const PDF_COLORS = {
  night: "#0C0D0B",
  paper: "#FAFBF6",
  ink: "#1F211C",
  muted: "#5C6157",
  separator: "#E4E7DF",
  volt: "#B5FF56",
  chalk: "#F5F5F4",
  panel: "#EEF0E8",
};

/** Families the fonts below register under; one entry per Google Fonts unicode subset. */
export const FONT_STACKS = {
  en: { body: ["Barlow", "Tajawal-ar"], display: ["BarlowCondensed"] },
  ar: { body: ["Tajawal-ar", "Tajawal-lat"], display: ["Changa-ar", "Changa-lat"] },
};

const face = (family: string, key: string, weight = 400, style: "normal" | "italic" = "normal") =>
  ({
    family,
    data: new Uint8Array(Buffer.from(FONT_DATA[key]!, "base64")),
    weight,
    style,
  }) satisfies FontFace;

/** Every face of the stacks above; pass to `registerFonts` (idempotent per process). */
export const brandFonts = (): FontFace[] => [
  face("Barlow", "barlow-latin-400", 400),
  face("Barlow", "barlow-latin-600", 600),
  face("Barlow", "barlow-latin-700", 700),
  face("BarlowCondensed", "barlow-condensed-latin-900-italic", 900, "italic"),
  face("Tajawal-ar", "tajawal-arabic-400", 400),
  face("Tajawal-ar", "tajawal-arabic-700", 700),
  face("Tajawal-lat", "tajawal-latin-400", 400),
  face("Tajawal-lat", "tajawal-latin-700", 700),
  face("Changa-ar", "changa-arabic", 400),
  face("Changa-ar", "changa-arabic", 700),
  face("Changa-lat", "changa-latin", 400),
  face("Changa-lat", "changa-latin", 700),
];

/** The outlined "Academorix" wordmark (`<lang>-light` for light paper, `<lang>-dark` on night). */
export function Wordmark({ variant, height }: { variant: string; height: number }) {
  const w = WORDMARKS[variant]!;
  const [, , vw, vh] = w.viewBox.split(" ").map(Number) as [number, number, number, number];
  return (
    <Svg viewBox={w.viewBox} style={{ height, width: (height * vw) / vh }}>
      <Polygon points={w.polyPoints} fill={w.polyFill} />
      <G transform={w.transform}>
        <Path d={w.d} fill={w.fill} />
      </G>
    </Svg>
  );
}
