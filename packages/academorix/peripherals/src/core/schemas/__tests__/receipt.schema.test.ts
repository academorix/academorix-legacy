import { describe, expect, it } from "vitest";

import { receiptSchema } from "../receipt.schema";

describe("receiptSchema", () => {
  it("takes a text receipt and a raster receipt", () => {
    expect(receiptSchema.parse({ orderId: "pay_01J", lines: ["Total AED 120.00"] })).toEqual({
      orderId: "pay_01J",
      lines: ["Total AED 120.00"],
    });
    const raster = { width: 576, height: 1, data: new Uint8Array(72) };
    expect(receiptSchema.parse({ orderId: "pay_2", lines: ["المجموع"], raster }).raster).toEqual(
      raster,
    );
  });

  it("keeps Stackra's limits: 64-character ids, 1000 lines of 256 characters", () => {
    expect(receiptSchema.safeParse({ orderId: "", lines: [] }).success).toBe(false);
    expect(receiptSchema.safeParse({ orderId: "x".repeat(65), lines: [] }).success).toBe(false);
    expect(
      receiptSchema.safeParse({ orderId: "p", lines: Array.from({ length: 1001 }, () => "x") })
        .success,
    ).toBe(false);
    expect(receiptSchema.safeParse({ orderId: "p", lines: ["x".repeat(257)] }).success).toBe(false);
  });

  it("refuses a printer command, a card number, a wide raster and an extra field", () => {
    expect(receiptSchema.safeParse({ orderId: "p", lines: ["\u001bp\u0000"] }).success).toBe(false);
    expect(
      receiptSchema.safeParse({ orderId: "p", lines: ["Card 4242 4242 4242 4242"] }).success,
    ).toBe(false);
    expect(receiptSchema.safeParse({ orderId: "p\u0000", lines: [] }).success).toBe(false);
    expect(
      receiptSchema.safeParse({
        orderId: "p",
        lines: [],
        raster: { width: 584, height: 1, data: new Uint8Array(73) },
      }).success,
    ).toBe(false);
    expect(receiptSchema.safeParse({ orderId: "p", lines: [], cut: false }).success).toBe(false);
  });
});
