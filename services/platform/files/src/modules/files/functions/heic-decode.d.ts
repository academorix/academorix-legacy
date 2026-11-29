/**
 * `heic-decode` ships no types (and @types/heic-decode describes v1). The one call `derive.ts`
 * needs: HEIC bytes in, the primary image's raw RGBA pixels out. The decode reads no metadata —
 * EXIF / GPS boxes never reach the pixel buffer — which is what keeps derived objects clean.
 */
declare module "heic-decode" {
  export interface DecodedImage {
    width: number;
    height: number;
    /** RGBA, `width * height * 4` bytes. */
    data: Uint8ClampedArray;
  }
  const decode: (input: { buffer: Buffer | ArrayBuffer | Uint8Array }) => Promise<DecodedImage>;
  export default decode;
}
