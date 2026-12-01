/**
 * Purpose: unit tests of `encodeBase64` against the RFC 4648 test vectors and every byte value.
 * Boundary: test only; the platform's `btoa` is the reference.
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h4 (the raster crosses into the native module as base64).
 */
import { describe, expect, it } from "vitest";

import { encodeBase64 } from "../encode-base64.function";

describe("encodeBase64", () => {
  it("matches the RFC 4648 vectors", () => {
    const vectors: ReadonlyArray<readonly [string, string]> = [
      ["", ""],
      ["f", "Zg=="],
      ["fo", "Zm8="],
      ["foo", "Zm9v"],
      ["foob", "Zm9vYg=="],
      ["fooba", "Zm9vYmE="],
      ["foobar", "Zm9vYmFy"],
    ];
    for (const [text, encoded] of vectors)
      expect(encodeBase64(new TextEncoder().encode(text))).toBe(encoded);
  });

  it("matches the platform's encoder on every byte value and odd lengths", () => {
    const all = Uint8Array.from({ length: 256 }, (_, index) => index);
    for (const length of [1, 2, 3, 254, 255, 256]) {
      const part = all.subarray(0, length);
      expect(encodeBase64(part)).toBe(btoa(String.fromCharCode(...part)));
    }
  });
});
