/**
 * Purpose: proves the phone's factory keeps every device off unless both switches are on: with the academy's Ops switch
 *          off (or missing) a saved, enabled printer and drawer refuse every call and no desk module is ever called;
 *          with the desk's own setting off, or settings that fail their schema, the same; a desktop or web driver is
 *          `wrong_platform`; a device a phone has no driver for is `no_driver`; a `printer_kick` drawer needs its
 *          printer on; and with both switches on the printer and the Sunmi drawer reach their modules.
 * Boundary: test only; recording stand-in modules.
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h4 (the Ops-switch-off refusal; an Ops switch per academy per device, off by
 *                     default).
 */
import { describe, expect, it } from "vitest";

import { CASH_DRAWER_STATUS } from "../../modules/cash-drawer/src/__tests__/cash-drawer-sdk.fixture";
import { RECEIPT_PRINTER_STATUS } from "../../modules/receipt-printer/src/__tests__/receipt-printer-sdk.fixture";
import { createMobilePeripherals } from "../functions/create-mobile-peripherals.function";
import { deskModules, deskSettings } from "./desk-modules.fixture";

const REFUSED = { ok: false, error: { code: "unavailable", capability: "print" } };
const READY = RECEIPT_PRINTER_STATUS.star.ready;
const RECEIPT = { orderId: "pay_1", lines: ["Total AED 120.00"] };

/** Every call a screen could make on the printer and the drawer, and every module call they could reach. */
async function expectNothingReached(
  peripherals: ReturnType<typeof createMobilePeripherals>,
  modules: ReturnType<typeof deskModules>,
) {
  expect(await peripherals.receiptPrinter.probe()).toEqual(REFUSED);
  expect(await peripherals.receiptPrinter.print(RECEIPT)).toEqual(REFUSED);
  expect(await peripherals.receiptPrinter.kickDrawer(2)).toEqual(REFUSED);
  expect(await peripherals.cashDrawer.probe()).toEqual(REFUSED);
  expect(await peripherals.cashDrawer.open()).toEqual(REFUSED);
  for (const call of [
    modules.receiptPrinter.status,
    modules.receiptPrinter.printLines,
    modules.receiptPrinter.printRaster,
    modules.receiptPrinter.kickDrawer,
    modules.cashDrawer.status,
    modules.cashDrawer.open,
  ])
    expect(call).not.toHaveBeenCalled();
}

describe("createMobilePeripherals: the Ops switch off", () => {
  it("refuses a saved, enabled printer and drawer while the academy's switches are missing, and calls no module", async () => {
    const modules = deskModules(READY, CASH_DRAWER_STATUS.sunmi.ready);
    const peripherals = createMobilePeripherals({
      academySwitches: {},
      savedDevices: deskSettings({ printer: true, drawer: true }),
      modules,
    });
    expect(peripherals.status.receiptPrinter).toBe("academy_off");
    expect(peripherals.status.cashDrawer).toBe("academy_off");
    await expectNothingReached(peripherals, modules);
  });

  it("refuses while the academy's switches are false, the Sunmi terminal's built-in drawer included", async () => {
    const modules = deskModules(RECEIPT_PRINTER_STATUS.sunmi.ready, CASH_DRAWER_STATUS.sunmi.ready);
    const peripherals = createMobilePeripherals({
      academySwitches: { receiptPrinter: false, cashDrawer: false },
      savedDevices: deskSettings({
        printer: true,
        drawer: true,
        printerDriver: "sunmi",
        drawerDriver: "sunmi",
      }),
      modules,
    });
    expect(peripherals.status).toMatchObject({
      receiptPrinter: "academy_off",
      cashDrawer: "academy_off",
    });
    await expectNothingReached(peripherals, modules);
  });

  it("refuses while the desk's own setting is off, or its saved settings fail the schema", async () => {
    for (const savedDevices of [
      deskSettings({ printer: false, drawer: false }),
      {},
      {
        receiptPrinter: {
          enabled: true,
          driver: "star",
          address: "tcp://192.168.1.20:9100",
          token: "x",
        },
      },
      "not settings",
    ]) {
      const modules = deskModules(READY, 0);
      const peripherals = createMobilePeripherals({
        academySwitches: { receiptPrinter: true, cashDrawer: true },
        savedDevices,
        modules,
      });
      expect(peripherals.status.receiptPrinter).toBe("device_off");
      await expectNothingReached(peripherals, modules);
    }
  });
});

describe("createMobilePeripherals: platforms and drivers", () => {
  it("leaves a desktop printer wrong_platform and the devices a phone has no driver for no_driver", async () => {
    const modules = deskModules(READY, 0);
    const peripherals = createMobilePeripherals({
      academySwitches: {
        receiptPrinter: true,
        labelPrinter: true,
        barcodeScanner: true,
        cardTerminal: true,
        customerDisplay: true,
      },
      savedDevices: {
        ...deskSettings({ printer: true, drawer: false, printerDriver: "escpos" }),
        labelPrinter: { enabled: true, driver: "zpl", address: "tcp://192.168.1.21:9100" },
        barcodeScanner: { enabled: true, driver: "keystroke" },
        cardTerminal: { enabled: true, driver: "stripe_terminal" },
        customerDisplay: { enabled: true, driver: "external" },
      },
      modules,
    });
    expect(peripherals.status).toEqual({
      receiptPrinter: "wrong_platform",
      labelPrinter: "wrong_platform",
      cashDrawer: "academy_off",
      barcodeScanner: "wrong_platform",
      cardTerminal: "no_driver",
      customerDisplay: "no_driver",
    });
    expect(await peripherals.receiptPrinter.print(RECEIPT)).toEqual(REFUSED);
    expect(modules.receiptPrinter.status).not.toHaveBeenCalled();
  });

  it("keeps a printer_kick drawer off while its printer's academy switch is off", async () => {
    const modules = deskModules(READY, 0);
    const peripherals = createMobilePeripherals({
      academySwitches: { receiptPrinter: false, cashDrawer: true },
      savedDevices: deskSettings({ printer: true, drawer: true }),
      modules,
    });
    expect(peripherals.status.cashDrawer).toBe("needs_receipt_printer");
    await expectNothingReached(peripherals, modules);
  });
});

describe("createMobilePeripherals: both switches on", () => {
  it("prints on the Star printer and opens the drawer through it (probe, then the pin 2 pulse)", async () => {
    const modules = deskModules(READY, 0);
    const peripherals = createMobilePeripherals({
      academySwitches: { receiptPrinter: true, cashDrawer: true },
      savedDevices: deskSettings({ printer: true, drawer: true }),
      modules,
    });
    expect(peripherals.status).toMatchObject({ receiptPrinter: "on", cashDrawer: "on" });
    expect(await peripherals.receiptPrinter.print(RECEIPT)).toEqual({
      ok: true,
      data: { printer: "star", orderId: "pay_1" },
    });
    expect(await peripherals.receiptPrinter.kickDrawer(2)).toEqual(REFUSED);
    expect(modules.receiptPrinter.kickDrawer).not.toHaveBeenCalled();
    expect(await peripherals.cashDrawer.open()).toEqual({ ok: true, data: undefined });
    expect(modules.receiptPrinter.kickDrawer).toHaveBeenCalledWith("star", "192.168.1.20", 2);
  });

  it("opens a Sunmi terminal's built-in drawer through the drawer module", async () => {
    const modules = deskModules(RECEIPT_PRINTER_STATUS.sunmi.ready, CASH_DRAWER_STATUS.sunmi.ready);
    const peripherals = createMobilePeripherals({
      academySwitches: { receiptPrinter: true, cashDrawer: true },
      savedDevices: deskSettings({
        printer: true,
        drawer: true,
        printerDriver: "sunmi",
        drawerDriver: "sunmi",
      }),
      modules,
    });
    expect(await peripherals.cashDrawer.open()).toEqual({ ok: true, data: undefined });
    expect(modules.cashDrawer.open).toHaveBeenCalledWith("sunmi");
    expect(modules.receiptPrinter.kickDrawer).not.toHaveBeenCalled();
  });
});
