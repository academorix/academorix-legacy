import type sharpType from "sharp";

import { KEY_GREEN } from "@academorix/brand/key-green";
import { ACADEMORIX_FONT_BASELINE } from "@academorix/brand/theme-definitions";
import {
  SHOWCASE_FORMAT_SIZE,
  isShowcaseVideoFormat,
  type ShowcaseCollageLayout,
  type ShowcaseFormat,
  type ShowcaseLanguage,
} from "@academorix/domain";

/*
 * The renderer seam (spec 059 requirement 5, ADR 0073). A renderer takes ids already resolved to
 * the derived, EXIF-free picture bytes and the words of one language, and answers the rendered
 * files. It runs inside this service on our own workers in the academy's data region: nothing is
 * sent to an outside render service (requirement 5.2), pictures and frames live only in this
 * call's memory (5.3), and every file is written without metadata (4.4).
 *
 *   StillRenderer  collages and photo sets with sharp: pictures cropped into the layout, the words
 *                  set as vector text in the brand's type (Barlow Condensed; Changa for Arabic),
 *                  the brand's volt as the one accent. PNG, no EXIF / XMP / IPTC.
 *   video          the three video formats are rendered by Remotion on our own workers (the
 *                  owner's word, SC-1) once its company licence is bought; until then
 *                  `rendererFor` answers none and the queue refuses video formats up front.
 */

export interface RenderInput {
  format: ShowcaseFormat;
  language: ShowcaseLanguage;
  layout: ShowcaseCollageLayout | null;
  /** heading, line, ribbon (any may be empty). */
  words: readonly string[];
  /** The pictures in order: derived WebP bytes from the media library. */
  pictures: readonly Buffer[];
}

export interface RenderedFile {
  mime: "image/png";
  ext: "png";
  bytes: Buffer;
  /** A photo set's slide, from 0; 0 for one-file formats. */
  slide: number;
}

export interface ShowcaseRenderer {
  readonly name: "still";
  supports(format: ShowcaseFormat): boolean;
  render(input: RenderInput): Promise<RenderedFile[]>;
}

/** The ground behind the pictures: the brand's ink. The accent is key green on dark. */
const GROUND = { r: 14, g: 18, b: 15 };
const ACCENT = KEY_GREEN.dark.hex;
const GUTTER = 12;
const BAND = 220;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Where each picture of a collage goes, inside the picture area above the words band. */
export function collageBoxes(layout: ShowcaseCollageLayout, width: number, height: number): Box[] {
  const w = width;
  const h = height - BAND;
  if (layout === "strip_of_three") {
    const cw = Math.floor((w - GUTTER * 2) / 3);
    return [0, 1, 2].map((i) => ({ left: i * (cw + GUTTER), top: 0, width: cw, height: h }));
  }
  if (layout === "one_big_three_small") {
    const big = Math.floor(((w - GUTTER) * 2) / 3);
    const small = w - big - GUTTER;
    const sh = Math.floor((h - GUTTER * 2) / 3);
    return [
      { left: 0, top: 0, width: big, height: h },
      ...[0, 1, 2].map((i) => ({
        left: big + GUTTER,
        top: i * (sh + GUTTER),
        width: small,
        height: sh,
      })),
    ];
  }
  const cw = Math.floor((w - GUTTER) / 2);
  const ch = Math.floor((h - GUTTER) / 2);
  return [0, 1, 2, 3].map((i) => ({
    left: (i % 2) * (cw + GUTTER),
    top: Math.floor(i / 2) * (ch + GUTTER),
    width: cw,
    height: ch,
  }));
}

const escapeXml = (s: string): string =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

/** The words band as SVG: heading, line and ribbon, right-aligned and RTL for Arabic. */
export function wordsSvg(
  words: readonly string[],
  language: ShowcaseLanguage,
  width: number,
  bandTop: number,
  bandHeight: number,
): string {
  const [heading = "", line = "", ribbon = ""] = words;
  const rtl = language === "ar";
  const x = rtl ? width - 48 : 48;
  const anchor = rtl ? "end" : "start";
  const dir = rtl ? ' direction="rtl"' : "";
  const display = rtl ? ACADEMORIX_FONT_BASELINE.arabicDisplay : ACADEMORIX_FONT_BASELINE.display;
  const body = rtl ? ACADEMORIX_FONT_BASELINE.arabic : ACADEMORIX_FONT_BASELINE.sans;
  const parts: string[] = [
    `<rect x="0" y="${bandTop}" width="${width}" height="${bandHeight}" fill="rgb(${GROUND.r},${GROUND.g},${GROUND.b})"/>`,
    `<rect x="${rtl ? width - 48 - 96 : 48}" y="${bandTop + 28}" width="96" height="8" fill="${ACCENT}"/>`,
  ];
  if (heading)
    parts.push(
      `<text x="${x}" y="${bandTop + 104}" text-anchor="${anchor}"${dir} font-family='${display}' font-size="64" font-weight="700" fill="#ffffff">${escapeXml(heading)}</text>`,
    );
  if (line)
    parts.push(
      `<text x="${x}" y="${bandTop + 156}" text-anchor="${anchor}"${dir} font-family='${body}' font-size="32" fill="#ffffff">${escapeXml(line)}</text>`,
    );
  if (ribbon)
    parts.push(
      `<text x="${x}" y="${bandTop + 200}" text-anchor="${anchor}"${dir} font-family='${display}' font-size="28" font-weight="700" fill="${ACCENT}">${escapeXml(ribbon)}</text>`,
    );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${bandTop + bandHeight}">${parts.join("")}</svg>`;
}

type Sharp = typeof sharpType;

/*
 * sharp (libvips, about 25 MiB resident) loads on the first render, not when the backend starts:
 * every service runs in one process and most requests never render (as files does, ACA-2096).
 */
let sharpLoad: Promise<Sharp> | undefined;
const loadSharp = (): Promise<Sharp> => (sharpLoad ??= import("sharp").then((m) => m.default));

async function cover(sharp: Sharp, picture: Buffer, box: Box): Promise<Buffer> {
  return sharp(picture)
    .rotate()
    .resize(box.width, box.height, { fit: "cover", position: "attention" })
    .png()
    .toBuffer();
}

async function canvas(
  sharp: Sharp,
  width: number,
  height: number,
  layers: { input: Buffer; left: number; top: number }[],
): Promise<Buffer> {
  // `withMetadata` is never called: sharp writes no EXIF, XMP or IPTC (requirement 4.4).
  return sharp({
    create: { width, height, channels: 3, background: GROUND },
  })
    .composite(layers)
    .png({ compressionLevel: 9 })
    .toBuffer();
}

export class StillRenderer implements ShowcaseRenderer {
  readonly name = "still" as const;

  supports(format: ShowcaseFormat): boolean {
    return format === "collage" || format === "photo_set";
  }

  async render(input: RenderInput): Promise<RenderedFile[]> {
    if (!this.supports(input.format)) throw new Error("showcase: format not supported");
    if (input.pictures.length === 0) throw new Error("showcase: no pictures");
    const sharp = await loadSharp();
    const { width, height } = SHOWCASE_FORMAT_SIZE[input.format];
    const band = Buffer.from(wordsSvg(input.words, input.language, width, height - BAND, BAND));
    if (input.format === "collage") {
      const boxes = collageBoxes(input.layout ?? "four_squares", width, height);
      const layers: { input: Buffer; left: number; top: number }[] = [];
      for (const [i, box] of boxes.entries()) {
        const pic = input.pictures[i];
        if (!pic) break;
        layers.push({ input: await cover(sharp, pic, box), left: box.left, top: box.top });
      }
      layers.push({ input: band, left: 0, top: 0 });
      return [
        {
          mime: "image/png",
          ext: "png",
          bytes: await canvas(sharp, width, height, layers),
          slide: 0,
        },
      ];
    }
    // A photo set: one slide per picture, the words band on the first and the last.
    const out: RenderedFile[] = [];
    const last = input.pictures.length - 1;
    for (const [i, pic] of input.pictures.entries()) {
      const withWords = i === 0 || i === last;
      const box = { left: 0, top: 0, width, height: withWords ? height - BAND : height };
      const layers = [{ input: await cover(sharp, pic, box), left: 0, top: 0 }];
      if (withWords) layers.push({ input: band, left: 0, top: 0 });
      out.push({
        mime: "image/png",
        ext: "png",
        bytes: await canvas(sharp, width, height, layers),
        slide: i,
      });
    }
    return out;
  }
}

const still = new StillRenderer();

/** The renderer for a format, or null when none is wired (the video formats, SC-1). */
export function rendererFor(format: ShowcaseFormat): ShowcaseRenderer | null {
  if (isShowcaseVideoFormat(format)) return null;
  return still.supports(format) ? still : null;
}
