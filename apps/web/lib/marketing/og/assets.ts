import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { Locale } from "@/lib/i18n/locale";

/**
 * Everything a share card draws that isn't text: the brand fonts (static TTF — Satori reads
 * TTF/OTF/WOFF, not the kit's WOFF2), the outlined wordmark per locale and the slash-field
 * pattern, both straight from `@academorix/brand` (outlined paths — no font needed).
 *
 * Read from disk relative to the app root (`next build` and `next start` run there); cards of
 * fixed routes are prerendered at build time, so only `/s/<token>` cards read these at request
 * time. Loaded once per process.
 */
const APP = process.cwd();
const FONTS = join(APP, "assets", "og");
const BRAND = join(APP, "..", "..", "packages", "brand", "assets");

type Weight = 500 | 700 | 800;
export interface OgFont {
  name: string;
  data: ArrayBuffer;
  weight: Weight;
  style: "normal" | "italic";
}

export interface OgAssets {
  fonts: OgFont[];
  /** `data:` URI of the locale's wordmark (night ground: chalk letters, volt slash). */
  wordmark: string;
  /** Wordmark aspect ratio (width / height), for sizing the `<img>`. */
  wordmarkRatio: number;
  /** `data:` URI of the pattern tile, and its size in px. */
  pattern: { uri: string; width: number; height: number };
}

const FONT_FILES: { file: string; name: string; weight: Weight; style?: "italic" }[] = [
  {
    file: "BarlowCondensed-ExtraBoldItalic.ttf",
    name: "Barlow Condensed",
    weight: 800,
    style: "italic",
  },
  { file: "Barlow-Medium.ttf", name: "Barlow", weight: 500 },
  { file: "Barlow-Bold.ttf", name: "Barlow", weight: 700 },
  { file: "Changa-ExtraBold.ttf", name: "Changa", weight: 800 },
  { file: "Tajawal-Medium.ttf", name: "Tajawal", weight: 500 },
  { file: "Tajawal-Bold.ttf", name: "Tajawal", weight: 700 },
];

const ARABIC_FAMILIES = new Set(["Changa", "Tajawal"]);

const svgUri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

/** Width / height from an SVG's `viewBox`. */
function ratioOf(svg: string): number {
  const box = /viewBox="([\d.\s-]+)"/.exec(svg)?.[1]?.trim().split(/\s+/).map(Number);
  return box && box[2] && box[3] ? box[2] / box[3] : 5;
}

/** An SVG tile's `width` / `height` attributes in px. */
function sizeOf(svg: string): { width: number; height: number } {
  const n = (attr: string) => Number(new RegExp(`\\s${attr}="([\\d.]+)"`).exec(svg)?.[1] ?? 80);
  return { width: n("width"), height: n("height") };
}

async function load(locale: Locale): Promise<OgAssets> {
  const wanted = FONT_FILES.filter((f) => locale === "ar" || !ARABIC_FAMILIES.has(f.name));
  const [fonts, wordmark, pattern] = await Promise.all([
    Promise.all(
      wanted.map(async (f) => {
        const buf = await readFile(join(FONTS, f.file));
        return {
          name: f.name,
          weight: f.weight,
          style: f.style ?? "normal",
          data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
        } satisfies OgFont;
      }),
    ),
    readFile(join(BRAND, "logos", `wordmark-${locale === "ar" ? "ar" : "en"}-dark.svg`), "utf8"),
    readFile(join(BRAND, "patterns", "slash-field-night.svg"), "utf8"),
  ]);
  return {
    fonts,
    wordmark: svgUri(wordmark),
    wordmarkRatio: ratioOf(wordmark),
    pattern: { uri: svgUri(pattern), ...sizeOf(pattern) },
  };
}

const cache = new Map<Locale, Promise<OgAssets>>();

/** The fonts and brand images for a locale's cards (cached per process). */
export function ogAssets(locale: Locale): Promise<OgAssets> {
  let hit = cache.get(locale);
  if (!hit) {
    hit = load(locale);
    // A failed read (missing file) shouldn't poison later renders.
    hit.catch(() => cache.delete(locale));
    cache.set(locale, hit);
  }
  return hit;
}
