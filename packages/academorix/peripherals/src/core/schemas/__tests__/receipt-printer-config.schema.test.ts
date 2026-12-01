import { describe, expect, it } from "vitest";

import { receiptPrinterConfigSchema } from "../receipt-printer-config.schema";

describe("receiptPrinterConfigSchema", () => {
  it("is off by default", () => {
    expect(receiptPrinterConfigSchema.parse({}).enabled).toBe(false);
  });

  it("needs an address for an enabled network or device printer only", () => {
    for (const driver of ["escpos", "epson", "star"])
      expect(receiptPrinterConfigSchema.safeParse({ enabled: true, driver }).success).toBe(false);
    for (const driver of ["sunmi", "pax", "memory"])
      expect(receiptPrinterConfigSchema.safeParse({ enabled: true, driver }).success).toBe(true);
    expect(receiptPrinterConfigSchema.safeParse({ enabled: false, driver: "escpos" }).success).toBe(
      true,
    );
    expect(
      receiptPrinterConfigSchema.parse({
        enabled: true,
        driver: "escpos",
        address: "tcp://10.0.0.20:9100",
      }).address,
    ).toBe("tcp://10.0.0.20:9100");
  });

  it("takes 58 mm or 80 mm paper only", () => {
    expect(receiptPrinterConfigSchema.parse({ paperWidthDots: 384 }).paperWidthDots).toBe(384);
    expect(receiptPrinterConfigSchema.safeParse({ paperWidthDots: 512 }).success).toBe(false);
  });
});
