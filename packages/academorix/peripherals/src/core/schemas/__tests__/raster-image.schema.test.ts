import { describe, expect, it } from "vitest";

import { rasterImageSchema } from "../raster-image.schema";

describe("rasterImageSchema", () => {
  it("takes a whole image whose bytes match its size", () => {
    const raster = { width: 10, height: 2, data: new Uint8Array(4) };
    expect(rasterImageSchema.parse(raster)).toEqual(raster);
  });

  it("refuses a mismatch, a fractional or zero size, an oversize image, plain arrays and extra fields", () => {
    for (const raster of [
      { width: 9, height: 1, data: new Uint8Array(1) },
      { width: 8.5, height: 1, data: new Uint8Array(2) },
      { width: 0, height: 1, data: new Uint8Array(0) },
      { width: 2056, height: 1, data: new Uint8Array(257) },
      { width: 8, height: 1_048_577, data: new Uint8Array(1_048_577) },
      { width: 8, height: 1, data: [255] },
      { width: 8, height: 1, data: new Uint8Array(1), command: "\u001bp" },
    ])
      expect(rasterImageSchema.safeParse(raster).success).toBe(false);
  });
});
