import { describe, expect, it } from "vitest";

import { escposReceipt } from "../escpos-receipt.function";
import { escposReceiptJob } from "../escpos-receipt-job.function";

describe("escposReceiptJob", () => {
  it("prints a text receipt as escposReceipt does", () => {
    expect(escposReceiptJob({ orderId: "pay_1", lines: ["Total 12.00"] })).toEqual(
      escposReceipt(["Total 12.00"]),
    );
  });

  it("prints the raster instead of the lines, then feeds and cuts", () => {
    const raster = { width: 16, height: 2, data: Uint8Array.from([0xff, 0x00, 0x0f, 0xf0]) };
    const bytes = [...escposReceiptJob({ orderId: "pay_2", lines: ["المجموع"], raster })];
    expect(bytes.slice(0, 2)).toEqual([0x1b, 0x40]);
    expect(bytes.slice(2, 14)).toEqual([0x1d, 0x76, 0x30, 0, 2, 0, 2, 0, 0xff, 0x00, 0x0f, 0xf0]);
    expect(bytes.slice(14)).toEqual([0x1b, 0x64, 4, 0x1d, 0x56, 0x01]);
  });

  it("refuses a raster whose data does not match its size", () => {
    const raster = { width: 9, height: 1, data: Uint8Array.from([0xff]) };
    expect(() => escposReceiptJob({ orderId: "pay_3", lines: [], raster })).toThrow(RangeError);
  });
});
