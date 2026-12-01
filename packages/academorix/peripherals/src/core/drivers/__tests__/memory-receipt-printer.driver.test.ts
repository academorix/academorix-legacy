import { describe, expect, it } from "vitest";

import { MemoryReceiptPrinterDriver } from "../memory-receipt-printer.driver";

const RECEIPT = { orderId: "pay_1", lines: ["Total 12.00"] };

describe("MemoryReceiptPrinterDriver", () => {
  it("records receipts and drawer pulses in order", async () => {
    const printer = new MemoryReceiptPrinterDriver();
    expect(await printer.probe()).toEqual({ ok: true, data: undefined });
    expect(await printer.print(RECEIPT)).toEqual({
      ok: true,
      data: { printer: "memory", orderId: "pay_1" },
    });
    expect(await printer.kickDrawer(5)).toEqual({ ok: true, data: undefined });
    expect(printer.printed).toEqual([RECEIPT]);
    expect(printer.kicks).toEqual([5]);
  });

  it("refuses every call while absent and records nothing", async () => {
    const printer = new MemoryReceiptPrinterDriver();
    printer.isPresent = false;
    const refused = { ok: false, error: { code: "unavailable", capability: "print" } };
    expect(await printer.probe()).toEqual(refused);
    expect(await printer.print(RECEIPT)).toEqual(refused);
    expect(await printer.kickDrawer(2)).toEqual(refused);
    expect(printer.printed).toEqual([]);
    expect(printer.kicks).toEqual([]);
  });
});
