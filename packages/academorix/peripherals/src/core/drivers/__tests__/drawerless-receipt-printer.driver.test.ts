import { describe, expect, it } from "vitest";

import { DrawerlessReceiptPrinterDriver } from "../drawerless-receipt-printer.driver";
import { MemoryReceiptPrinterDriver } from "../memory-receipt-printer.driver";
import { OffReceiptPrinterDriver } from "../off-receipt-printer.driver";

const refused = { ok: false, error: { code: "unavailable", capability: "print" } };

describe("DrawerlessReceiptPrinterDriver", () => {
  it("probes and prints through the printer it wraps", async () => {
    const printer = new MemoryReceiptPrinterDriver();
    const drawerless = new DrawerlessReceiptPrinterDriver(printer);
    expect(await drawerless.probe()).toEqual({ ok: true, data: undefined });
    expect(await drawerless.print({ orderId: "pay_1", lines: ["Total 12.00"] })).toEqual({
      ok: true,
      data: { printer: "memory", orderId: "pay_1" },
    });
    expect(printer.printed).toEqual([{ orderId: "pay_1", lines: ["Total 12.00"] }]);
  });

  it("refuses every drawer pulse without reaching the printer", async () => {
    const printer = new MemoryReceiptPrinterDriver();
    const drawerless = new DrawerlessReceiptPrinterDriver(printer);
    expect(await drawerless.kickDrawer()).toEqual(refused);
    expect(printer.kicks).toEqual([]);
  });

  it("refuses as the printer does when the printer is off", async () => {
    const drawerless = new DrawerlessReceiptPrinterDriver(new OffReceiptPrinterDriver());
    expect(await drawerless.probe()).toEqual(refused);
    expect(await drawerless.print({ orderId: "pay_2", lines: [] })).toEqual(refused);
  });
});
