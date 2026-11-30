import sharp from "sharp";
import { describe, expect, it } from "vitest";

import {
  LOGO_ICON_VARIANTS,
  renderSvgLogoVariants,
  svgRenders,
} from "../functions/svg-raster.function";
import { sanitizeSvg } from "../functions/svg-sanitize.function";

/*
 * Raster copies of an SVG logo (backlog V10). Pure (sharp only): also runs with a plain
 * `vitest run platform/files/svg-raster.test.ts`.
 */

const NS = 'xmlns="http://www.w3.org/2000/svg"';

function clean(source: string): Buffer {
  const r = sanitizeSvg(Buffer.from(source));
  if (!r.ok) throw new Error(r.reason);
  return r.svg;
}

/** A small crest: a 24 px viewBox, so every copy must be drawn larger than its intrinsic size. */
const CREST = clean(
  `<svg ${NS} viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#0e7c66"/><path d="M6 12l4 4 8-8" stroke="#fff" stroke-width="2" fill="none"/></svg>`,
);
/** A wide wordmark (4:1). */
const WORDMARK = clean(
  `<svg ${NS} width="400" height="100"><rect width="400" height="100" rx="12" fill="#12355b"/></svg>`,
);

describe("renderSvgLogoVariants", () => {
  it("writes the two WebP sizes and the whole PNG set", async () => {
    const out = await renderSvgLogoVariants(CREST, ["256", "1024"]);
    expect(out.map((v) => v.name)).toEqual(["256", "1024", ...LOGO_ICON_VARIANTS]);
    const meta = Object.fromEntries(
      await Promise.all(out.map(async (v) => [v.name, await sharp(v.bytes).metadata()] as const)),
    );
    expect(meta["256"]).toMatchObject({ format: "webp", width: 256, height: 256 });
    expect(meta["1024"]).toMatchObject({ format: "webp", width: 1024, height: 1024 });
    for (const px of [16, 32, 48])
      expect(meta[`favicon-${px}`]).toMatchObject({ format: "png", width: px, height: px });
    expect(meta["apple-180"]).toMatchObject({ format: "png", width: 180, height: 180 });
    expect(meta["maskable-192"]).toMatchObject({ format: "png", width: 192, height: 192 });
    expect(meta["maskable-512"]).toMatchObject({ format: "png", width: 512, height: 512 });
    expect(meta["email"]).toMatchObject({ format: "png", width: 144, height: 144 });
  });

  it("draws a small vector sharp at a large size (not a scaled-up bitmap)", async () => {
    const [big] = await renderSvgLogoVariants(CREST, ["1024"]);
    const { data, info } = await sharp(big!.bytes).raw().toBuffer({ resolveWithObject: true });
    // The centre of the crest is the brand green, and the far corner is transparent.
    const at = (x: number, y: number) => {
      const i = (y * info.width + x) * info.channels;
      return [...data.subarray(i, i + info.channels)];
    };
    const [r, g, b, a] = at(512, 880);
    expect(a).toBe(255);
    expect(Math.abs(r! - 0x0e) + Math.abs(g! - 0x7c) + Math.abs(b! - 0x66)).toBeLessThan(24);
    expect(at(2, 2)[3]).toBe(0);
  });

  it("keeps a wide logo's shape and pads the square icons", async () => {
    const out = await renderSvgLogoVariants(WORDMARK, ["256"]);
    const get = (name: string) => out.find((v) => v.name === name)!.bytes;
    expect(await sharp(get("256")).metadata()).toMatchObject({ width: 256, height: 64 });
    // 4:1 inside 600 x 144: the height binds (the width is within a pixel or two of 576).
    const email = await sharp(get("email")).metadata();
    expect(email.height).toBe(144);
    expect(Math.abs((email.width ?? 0) - 576)).toBeLessThanOrEqual(3);
    // Apple touch and maskable icons are opaque (white), with the logo inside the safe zone.
    for (const name of ["apple-180", "maskable-512"]) {
      const { data, info } = await sharp(get(name)).raw().toBuffer({ resolveWithObject: true });
      const corner = [...data.subarray(0, info.channels)];
      expect(corner).toEqual([255, 255, 255, 255]);
    }
    // A favicon keeps its transparency.
    const fav = await sharp(get("favicon-32")).raw().toBuffer({ resolveWithObject: true });
    expect(fav.data[3]).toBe(0);
  });
});

describe("svgRenders", () => {
  it("answers yes for a logo and no for bytes the renderer cannot draw", async () => {
    expect(await svgRenders(CREST)).toBe(true);
    expect(await svgRenders(Buffer.from("not an image"))).toBe(false);
    expect(await svgRenders(Buffer.from(`<svg ${NS}/>`))).toBe(false);
  });

  it("refuses a canvas beyond the pixel limit instead of drawing it", async () => {
    const huge = clean(
      `<svg ${NS} width="20000" height="20000"><rect width="20000" height="20000"/></svg>`,
    );
    expect(await svgRenders(huge)).toBe(false);
  });
});

describe("what the sanitiser leaves cannot reach outside the file", () => {
  it("a hostile upload renders the same as its harmless drawing", async () => {
    const hostile = clean(
      `<svg ${NS} xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 24 24">
         <image width="24" height="24" xlink:href="file:///etc/passwd"/>
         <image width="24" height="24" href="https://evil.example/t.png"/>
         <use href="file:///etc/hosts#x"/>
         <style>@import url("file:///etc/passwd");</style>
         <rect width="24" height="24" fill="url(https://evil.example/p.svg#g) #0e7c66" style="filter:url(file:///x)"/>
         <circle cx="12" cy="12" r="11" fill="#0e7c66"/>
       </svg>`,
    );
    const plain = clean(
      `<svg ${NS} viewBox="0 0 24 24"><rect width="24" height="24"/><circle cx="12" cy="12" r="11" fill="#0e7c66"/></svg>`,
    );
    expect(hostile.toString()).toBe(plain.toString());
    const [a] = await renderSvgLogoVariants(hostile, ["256"]);
    const [b] = await renderSvgLogoVariants(plain, ["256"]);
    expect(a!.bytes.equals(b!.bytes)).toBe(true);
  });
});
