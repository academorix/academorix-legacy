/**
 * Purpose: `encodeBase64`, the standard base64 (RFC 4648, with padding) of a byte array: how a raster's packed rows
 *          cross into the native module as one string instead of a long number array.
 * Boundary: pure; no `Buffer` and no `btoa`, so it runs the same in Hermes and in node tests. The native side decodes
 *           it with the platform's own decoder (`android.util.Base64`, `Data(base64Encoded:)`).
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4 (the Arabic raster path on phones).
 */

/** The base64 alphabet. */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The alphabet character of a 6-bit value. */
const charOf = (value: number): string => ALPHABET.charAt(value & 0x3f);

/**
 * The base64 text of `bytes`.
 *
 * @example
 * encodeBase64(Uint8Array.of(0xff, 0x00)); // "/wA="
 */
export function encodeBase64(bytes: Uint8Array): string {
  let out = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index] ?? 0;
    const b = bytes[index + 1] ?? 0;
    const c = bytes[index + 2] ?? 0;
    const left = bytes.length - index;
    out += charOf(a >> 2) + charOf((a << 4) | (b >> 4));
    out += left > 1 ? charOf((b << 2) | (c >> 6)) : "=";
    out += left > 2 ? charOf(c) : "=";
  }
  return out;
}
