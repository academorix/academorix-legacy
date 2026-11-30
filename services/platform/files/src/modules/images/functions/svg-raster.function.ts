import { loadSharp } from "./sharp-lazy.function";

/*
 * Raster copies of a sanitised SVG logo (backlog V10). Email clients, favicons, the Apple touch
 * icon and the installable-app icon need pixels, and no browser is ever handed the vector as the
 * academy's public logo: what goes to the public bucket are these PNG / WebP copies only.
 *
 * ONLY bytes written by `sanitizeSvg` may come here (the callers check `isSanitizedSvg`): the
 * renderer (librsvg inside sharp) would otherwise follow `<image href="file://…">` and similar.
 * Each render is bounded in pixels and in time, so a heavy filter or a huge canvas fails instead
 * of holding a worker.
 */

/** PNG copies written beside the WebP sizes, under `<objectKey>/v/<name>`. */
export const LOGO_ICON_VARIANTS = [
  "favicon-16",
  "favicon-32",
  "favicon-48",
  "apple-180",
  "maskable-192",
  "maskable-512",
  "email",
] as const;
export type LogoIconVariant = (typeof LOGO_ICON_VARIANTS)[number];
export const isLogoIconVariant = (v: string): v is LogoIconVariant =>
  (LOGO_ICON_VARIANTS as readonly string[]).includes(v);

const MAX_PIXELS = 16_000_000;
const RENDER_SECONDS = 10;
const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };

/** The email header shows the logo about 48 px tall; three times that stays sharp on any screen. */
const EMAIL_BOX = { width: 600, height: 144 };

/**
 * The SVG drawn to fit inside `width` × `height`, as PNG. The vector is rasterised at a density
 * that reaches the target size (a 24 px icon asked for at 512 px is drawn sharp, not scaled up).
 */
async function draw(svg: Buffer, width: number, height: number): Promise<Buffer> {
  const sharp = await loadSharp();
  const meta = await sharp(svg, { limitInputPixels: MAX_PIXELS }).metadata();
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  if (!(w > 0 && h > 0)) throw new Error("svg has no intrinsic size");
  const scale = Math.min(width / w, height / h);
  const density = Math.min(2400, Math.max(72, Math.ceil(72 * scale)));
  return sharp(svg, { density, limitInputPixels: MAX_PIXELS })
    .timeout({ seconds: RENDER_SECONDS })
    .resize({ width, height, fit: "inside" })
    .png()
    .toBuffer();
}

/** `inner` centred on a `size` × `size` canvas. */
const onSquare = async (inner: Buffer, size: number, background: typeof WHITE) =>
  (await loadSharp())({ create: { width: size, height: size, channels: 4, background } })
    .composite([{ input: inner, gravity: "centre" }])
    .png()
    .toBuffer();

/** Whether the renderer can draw this (sanitised) SVG at all. Checked before the file is stored. */
export async function svgRenders(svg: Buffer): Promise<boolean> {
  try {
    await draw(svg, 64, 64);
    return true;
  } catch {
    return false;
  }
}

export interface RenderedVariant {
  name: string;
  bytes: Buffer;
}

/**
 * Every copy of an SVG logo: the two WebP sizes every logo has (`256`, `1024`) and the PNG set.
 *   favicon-16 / 32 / 48   square, transparent
 *   apple-180              square on white (iOS draws transparency as black), 12 % margin
 *   maskable-192 / 512     square on white, the logo inside the centre 56 % (the safe zone of a
 *                          maskable icon is a circle of 80 % of the canvas)
 *   email                  up to 600 × 144, transparent
 */
export async function renderSvgLogoVariants(
  svg: Buffer,
  webpSizes: readonly string[],
): Promise<RenderedVariant[]> {
  const out: RenderedVariant[] = [];
  for (const size of webpSizes) {
    const px = Number(size);
    out.push({
      name: size,
      bytes: await (
        await loadSharp()
      )(await draw(svg, px, px))
        .webp({ quality: 90 })
        .toBuffer(),
    });
  }
  for (const px of [16, 32, 48])
    out.push({ name: `favicon-${px}`, bytes: await onSquare(await draw(svg, px, px), px, CLEAR) });
  out.push({
    name: "apple-180",
    bytes: await onSquare(await draw(svg, 136, 136), 180, WHITE),
  });
  for (const px of [192, 512]) {
    const inner = Math.floor(px * 0.56);
    out.push({
      name: `maskable-${px}`,
      bytes: await onSquare(await draw(svg, inner, inner), px, WHITE),
    });
  }
  out.push({ name: "email", bytes: await draw(svg, EMAIL_BOX.width, EMAIL_BOX.height) });
  return out;
}
