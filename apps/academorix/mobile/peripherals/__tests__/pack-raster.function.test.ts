/**
 * Purpose: proves `packRaster` packs RGBA pixels into the h1 1-bit raster (most significant bit first, padded rows,
 *          alpha over white, the threshold) and refuses a malformed image, and that an Arabic receipt drawn on the phone
 *          reaches the printer as exactly those packed rows through the native factory, never as text.
 * Boundary: test only; the "drawing" is a synthetic RGBA image (in the app, Skia's `makeImageFromView` + `readPixels`
 *           of the receipt view, where the platform shaped the Arabic).
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h4 (the Arabic raster output test).
 */
import { isEscposText, receiptSchema } from "@academorix/peripherals";
import { describe, expect, it } from "vitest";

import { RECEIPT_PRINTER_STATUS } from "../../modules/receipt-printer/src/__tests__/receipt-printer-sdk.fixture";
import { encodeBase64 } from "../../modules/receipt-printer/src/functions/encode-base64.function";
import { createMobilePeripherals } from "../functions/create-mobile-peripherals.function";
import { packRaster } from "../functions/pack-raster.function";
import { deskModules } from "./desk-modules.fixture";

/** An RGBA image of `width` × `height` where `ink(x, y)` paints black and the rest stays white. */
function drawn(width: number, height: number, ink: (x: number, y: number) => boolean): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const value = ink(x, y) ? 0 : 255;
      rgba.set([value, value, value, 255], at);
    }
  return rgba;
}

describe("packRaster", () => {
  it("packs black dots most significant bit first and pads each row to a whole byte", () => {
    const image = drawn(10, 2, (x, y) => (y === 0 ? x === 0 || x === 9 : x < 8));
    expect(packRaster(image, 10, 2)).toEqual({
      width: 10,
      height: 2,
      data: Uint8Array.of(0b1000_0000, 0b0100_0000, 0xff, 0x00),
    });
  });

  it("lays transparent pixels over white and grey ones against the threshold", () => {
    const rgba = Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 255, 100, 100, 100, 255, 200, 200, 200, 255);
    expect(packRaster(rgba, 4, 1).data).toEqual(Uint8Array.of(0b0110_0000));
    expect(packRaster(rgba, 4, 1, 220).data).toEqual(Uint8Array.of(0b0111_0000));
  });

  it("refuses a size that is not whole and positive, or pixels that do not match it", () => {
    expect(() => packRaster(new Uint8Array(4), 0, 1)).toThrow(RangeError);
    expect(() => packRaster(new Uint8Array(4), 1.5, 1)).toThrow(RangeError);
    expect(() => packRaster(new Uint8Array(7), 2, 1)).toThrow(RangeError);
  });
});

describe("an Arabic receipt on a phone", () => {
  it("is drawn, packed and printed as its raster, which receiptSchema accepts", async () => {
    const lines = ["أكاديمية", "المجموع ١٢٠٫٠٠ د.إ"];
    expect(isEscposText(lines)).toBe(false);
    const width = 384;
    const height = 24;
    const raster = packRaster(
      drawn(width, height, (x, y) => (x + y) % 3 === 0),
      width,
      height,
    );
    const receipt = { orderId: "pay_ar_1", lines, raster };
    expect(receiptSchema.safeParse(receipt).success).toBe(true);

    const modules = deskModules(RECEIPT_PRINTER_STATUS.sunmi.ready, 0);
    const peripherals = createMobilePeripherals({
      academySwitches: { receiptPrinter: true },
      savedDevices: { receiptPrinter: { enabled: true, driver: "sunmi", paperWidthDots: 384 } },
      modules,
    });
    expect(await peripherals.receiptPrinter.print(receipt)).toEqual({
      ok: true,
      data: { printer: "sunmi", orderId: "pay_ar_1" },
    });
    expect(modules.receiptPrinter.printRaster).toHaveBeenCalledTimes(1);
    expect(modules.receiptPrinter.printRaster).toHaveBeenCalledWith(
      "sunmi",
      "",
      384,
      24,
      encodeBase64(raster.data),
    );
    expect(modules.receiptPrinter.printLines).not.toHaveBeenCalled();
  });

  it("is refused when drawn wider than the desk's paper", async () => {
    const modules = deskModules(RECEIPT_PRINTER_STATUS.sunmi.ready, 0);
    const peripherals = createMobilePeripherals({
      academySwitches: { receiptPrinter: true },
      savedDevices: { receiptPrinter: { enabled: true, driver: "sunmi", paperWidthDots: 384 } },
      modules,
    });
    const raster = packRaster(
      drawn(576, 2, () => true),
      576,
      2,
    );
    expect(
      await peripherals.receiptPrinter.print({ orderId: "pay_ar_2", lines: ["المجموع"], raster }),
    ).toEqual({
      ok: false,
      error: { code: "unavailable", capability: "print" },
    });
    expect(modules.receiptPrinter.printRaster).not.toHaveBeenCalled();
  });
});
