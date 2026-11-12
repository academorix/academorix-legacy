/*
 * #16: which background an uploaded logo is made for, from its pixels. A mostly-bright mark
 * (a white wordmark) belongs on dark backgrounds; anything else on light ones. Transparent
 * pixels are ignored, so a PNG's empty canvas never counts as "white". Only a suggestion: the
 * owner can move the logo to the other slot. Measured from the local preview (an object URL), so
 * no CORS; an image the browser won't let us read is simply not analysed (no warning, no guess).
 */

export type LogoSlot = "light" | "dark";

/** Mean relative luminance (0–1) of the opaque pixels, or null when there is nothing opaque. */
export function meanLuminance(rgba: ArrayLike<number>): number | null {
  let sum = 0;
  let weight = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const a = rgba[i + 3]! / 255;
    if (a < 0.5) continue;
    // Relative luminance (sRGB coefficients; gamma ignored — a coarse bright / dark split).
    sum += (0.2126 * rgba[i]! + 0.7152 * rgba[i + 1]! + 0.0722 * rgba[i + 2]!) / 255;
    weight += 1;
  }
  return weight === 0 ? null : sum / weight;
}

/** RGBA bytes → the slot, or null when there is nothing opaque to measure. */
export function slotForPixels(rgba: ArrayLike<number>): LogoSlot | null {
  const mean = meanLuminance(rgba);
  if (mean === null) return null;
  return mean > 0.7 ? "dark" : "light";
}

/** A mostly-white mark vanishes on a light tile; a mostly-black one on a dark tile. */
const VANISHES_ON_LIGHT = 0.8;
const VANISHES_ON_DARK = 0.25;

/** Whether a logo of this mean luminance stays visible on a light and on a dark background. */
export function logoReads(mean: number): Record<LogoSlot, boolean> {
  return { light: mean <= VANISHES_ON_LIGHT, dark: mean >= VANISHES_ON_DARK };
}

export interface LogoLook {
  /** The slot the pixels suggest. */
  slot: LogoSlot;
  mean: number;
}

/** Load `url` into a small canvas and measure it; null when the image can't be read. */
export async function analyseLogo(url: string): Promise<LogoLook | null> {
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    const size = 32;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    const mean = meanLuminance(ctx.getImageData(0, 0, size, size).data);
    if (mean === null) return null;
    return { slot: mean > 0.7 ? "dark" : "light", mean };
  } catch {
    return null;
  }
}

/** Load `url` into a small canvas and suggest a slot; null when the image can't be read. */
export async function suggestLogoSlot(url: string): Promise<LogoSlot | null> {
  return (await analyseLogo(url))?.slot ?? null;
}

/**
 * The image types a logo or tab icon may be uploaded as. One list for both slots, so allowing a
 * new type (SVG, behind its flag) is a one-line change here.
 */
export const LOGO_ACCEPT: readonly string[] = ["image/png", "image/jpeg", "image/webp"];
/**
 * With the `branding.svgLogo` flag on (backlog V10; off by default). The files service stores a
 * sanitised copy of an SVG and makes the PNG copies; it refuses one it cannot make safe.
 */
export const LOGO_ACCEPT_SVG: readonly string[] = [...LOGO_ACCEPT, "image/svg+xml"];

/**
 * What a saved logo / icon value is. The theme stores a file id (`fil_…`, an upload), an https
 * address, or nothing; the box a person is typing an address into holds anything else for a
 * moment. The slot shows the file or the address, and the address box never blanks a file.
 */
export type SlotSource =
  | { kind: "none" }
  | { kind: "file"; id: string }
  | { kind: "url"; url: string }
  | { kind: "text"; text: string };

export function slotSource(value: string | null | undefined): SlotSource {
  const v = value?.trim();
  if (!v) return { kind: "none" };
  if (v.startsWith("fil_")) return { kind: "file", id: v };
  if (v.startsWith("https://")) return { kind: "url", url: v };
  return { kind: "text", text: v };
}

/** Whether the slot has something to preview (an upload or a complete https address). */
export const slotHasImage = (s: SlotSource): boolean => s.kind === "file" || s.kind === "url";

/** What the "or an image address" box shows: the address, never the id of an upload. */
export function slotAddressText(s: SlotSource): string {
  return s.kind === "url" ? s.url : s.kind === "text" ? s.text : "";
}
