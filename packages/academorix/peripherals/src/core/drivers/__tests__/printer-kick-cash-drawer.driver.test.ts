import { describe, expect, it } from "vitest";

import { MemoryReceiptPrinterDriver } from "../memory-receipt-printer.driver";
import { OffReceiptPrinterDriver } from "../off-receipt-printer.driver";
import { PrinterKickCashDrawerDriver } from "../printer-kick-cash-drawer.driver";

describe("PrinterKickCashDrawerDriver", () => {
  it("pulses the configured pin through the printer", async () => {
    const printer = new MemoryReceiptPrinterDriver();
    const drawer = new PrinterKickCashDrawerDriver(printer, 5);
    expect(await drawer.probe()).toEqual({ ok: true, data: undefined });
    expect(await drawer.open()).toEqual({ ok: true, data: undefined });
    expect(printer.kicks).toEqual([5]);
  });

  it("refuses as its printer does, and never pulses an absent or switched-off printer", async () => {
    const printer = new MemoryReceiptPrinterDriver();
    printer.isPresent = false;
    const refused = { ok: false, error: { code: "unavailable", capability: "print" } };
    expect(await new PrinterKickCashDrawerDriver(printer, 2).probe()).toEqual(refused);
    expect(await new PrinterKickCashDrawerDriver(printer, 2).open()).toEqual(refused);
    expect(printer.kicks).toEqual([]);
    expect(await new PrinterKickCashDrawerDriver(new OffReceiptPrinterDriver(), 2).open()).toEqual(
      refused,
    );
  });
});
