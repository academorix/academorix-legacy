import type { Locale } from "@/src/functions/i18n/locale.function";

import { OG_FONT_BASE64, OG_SVG } from "./assets.embedded.function";

/**
 * Everything a share card draws that isn't text: the brand fonts (static TTF — Satori reads
 * TTF/OTF/WOFF, not the kit's WOFF2), the outlined wordmark per locale and the slash-field
 * pattern, both straight from `@academorix/brand` (outlined paths — no font needed).
 *
 * The bytes are embedded (`assets.embedded.ts`, from `scripts/gen-og-assets.mjs`), not read from
 * disk: the Cloudflare Worker has no filesystem, and `/s/<token>` cards render per request.
 */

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
  // Cyrillic fallback after Barlow (Barlow has none), as on the site: ACADEMORIX_CYRILLIC_FALLBACK.
  {
    file: "RobotoCondensed-ExtraBoldItalic.ttf",
    name: "Roboto Condensed",
    weight: 800,
    style: "italic",
  },
  { file: "Roboto-Medium.ttf", name: "Roboto", weight: 500 },
  { file: "Roboto-Bold.ttf", name: "Roboto", weight: 700 },
];

const ARABIC_FAMILIES = new Set(["Changa", "Tajawal"]);
const CYRILLIC_FAMILIES = new Set(["Roboto Condensed", "Roboto"]);

const svgUri = (svg: string) => {
  let bin = "";
  for (const b of new TextEncoder().encode(svg)) bin += String.fromCharCode(b);
  return `data:image/svg+xml;base64,${btoa(bin)}`;
};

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

/** Base64 → the ArrayBuffer Satori wants (no Node `Buffer`: the Worker may lack it). */
function bytesOf(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

function load(locale: Locale): OgAssets {
  // Arabic faces only on /ar; the Cyrillic fallback everywhere else (Latin text never uses it).
  const wanted = FONT_FILES.filter((f) =>
    locale === "ar" ? !CYRILLIC_FAMILIES.has(f.name) : !ARABIC_FAMILIES.has(f.name),
  );
  const wordmark = OG_SVG[`wordmark-${locale === "ar" ? "ar" : "en"}-dark.svg`]!;
  const pattern = OG_SVG["slash-field-night.svg"]!;
  return {
    fonts: wanted.map((f) => ({
      name: f.name,
      weight: f.weight,
      style: f.style ?? "normal",
      data: bytesOf(OG_FONT_BASE64[f.file]!),
    })),
    wordmark: svgUri(wordmark),
    wordmarkRatio: ratioOf(wordmark),
    pattern: { uri: svgUri(pattern), ...sizeOf(pattern) },
  };
}

const cache = new Map<Locale, OgAssets>();

/** The fonts and brand images for a locale's cards (cached per process). */
export async function ogAssets(locale: Locale): Promise<OgAssets> {
  let hit = cache.get(locale);
  if (!hit) {
    hit = load(locale);
    cache.set(locale, hit);
  }
  return hit;
}
