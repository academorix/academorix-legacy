import { describe, expect, it } from "vitest";

import { escposRaster } from "../escpos-raster.function";

describe("escposRaster", () => {
  it("frames a small image as one GS v 0 band, as Stackra's kitchen ticket did", () => {
    const raster = { width: 16, height: 2, data: Uint8Array.from([0xff, 0x00, 0x0f, 0xf0]) };
    expect([...escposRaster(raster)]).toEqual([
      0x1d, 0x76, 0x30, 0, 2, 0, 2, 0, 0xff, 0x00, 0x0f, 0xf0,
    ]);
  });

  it("splits a tall image into bands of at most 255 rows", () => {
    const raster = { width: 8, height: 300, data: new Uint8Array(300).fill(0xaa) };
    const bytes = [...escposRaster(raster)];
    expect(bytes.slice(0, 8)).toEqual([0x1d, 0x76, 0x30, 0, 1, 0, 255, 0]);
    expect(bytes.slice(8 + 255, 8 + 255 + 8)).toEqual([0x1d, 0x76, 0x30, 0, 1, 0, 45, 0]);
    expect(bytes).toHaveLength(8 + 255 + 8 + 45);
  });

  it("refuses a malformed image", () => {
    expect(() => escposRaster({ width: 9, height: 1, data: Uint8Array.of(0xff) })).toThrow(
      RangeError,
    );
    expect(() => escposRaster({ width: 0, height: 1, data: new Uint8Array(0) })).toThrow(
      RangeError,
    );
    expect(() => escposRaster({ width: 8.5, height: 1, data: Uint8Array.of(1, 2) })).toThrow(
      RangeError,
    );
    expect(() => escposRaster({ width: 1032, height: 1, data: new Uint8Array(129) })).toThrow(
      RangeError,
    );
  });
});
