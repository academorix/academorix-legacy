import { describe, expect, it } from "vitest";

import { escposReceipt } from "../escpos-receipt.function";

/** Initialise, and feed 4 lines then cut partially. */
const INIT = [0x1b, 0x40];
const FEED_AND_CUT = [0x1b, 0x64, 4, 0x1d, 0x56, 0x01];

describe("escposReceipt", () => {
  it("prints each line and cuts", () => {
    expect([...escposReceipt(["Hi", "12.00"])]).toEqual([
      ...INIT,
      0x48,
      0x69,
      0x0a,
      0x31,
      0x32,
      0x2e,
      0x30,
      0x30,
      0x0a,
      ...FEED_AND_CUT,
    ]);
  });

  it("cuts an empty receipt", () => {
    expect([...escposReceipt([])]).toEqual([...INIT, ...FEED_AND_CUT]);
  });

  it("prints control bytes and other scripts as ?, so no line carries a command", () => {
    expect([...escposReceipt(["a\u001bp\u0000é😀"])]).toEqual([
      ...INIT,
      0x61,
      0x3f,
      0x70,
      0x3f,
      0x3f,
      0x3f,
      0x0a,
      ...FEED_AND_CUT,
    ]);
  });

  it("never lets a drawer kick or a cut through a line", () => {
    const bytes = [...escposReceipt(["\u001bp\u0000\u0019ú", "\u001dV\u0001"])];
    const body = bytes.slice(INIT.length, bytes.length - FEED_AND_CUT.length);
    expect(body.filter((byte) => byte < 0x20 && byte !== 0x0a)).toEqual([]);
  });

  it("prints Arabic as ?, which is why Arabic receipts print as a raster", () => {
    expect([...escposReceipt(["مرحبا"])].slice(2, 7)).toEqual([0x3f, 0x3f, 0x3f, 0x3f, 0x3f]);
  });
});
