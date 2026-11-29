import type sharpType from "sharp";

/*
 * `sharp` (libvips, about 25 MiB resident) and `heic-decode` (a libheif WASM, about 20 MiB) are
 * loaded on the first image they have to process, not when the backend starts: every service runs
 * in one process, and most requests never touch an image (ACA-2096, the 512 MiB staging cap).
 */
let sharpLoad: Promise<typeof sharpType> | undefined;
export const loadSharp = (): Promise<typeof sharpType> =>
  (sharpLoad ??= import("sharp").then((m) => m.default));

type HeicDecode = (input: { buffer: ArrayBufferLike | ArrayBufferView }) => Promise<{
  width: number;
  height: number;
  data: Uint8ClampedArray;
}>;
let heicLoad: Promise<HeicDecode> | undefined;
export const loadHeicDecode = (): Promise<HeicDecode> =>
  (heicLoad ??= import("heic-decode").then((m) => m.default as unknown as HeicDecode));
