import { describe, expect, it } from "vitest";

import type { ReceiptPrinter } from "../../../contracts/ports/receipt-printer.port";
import { DEVICE_KEYS } from "../../constants/device-keys.constant";
import { MemoryReceiptPrinterDriver } from "../../drivers/memory-receipt-printer.driver";
import { deviceConfigsSchema } from "../../schemas/device-configs.schema";
import type { AcademySwitches } from "../../types/academy-switches.type";
import type { PeripheralsPlatform } from "../../types/peripherals-platform.type";
import type { PeripheralsProvider } from "../../types/peripherals-provider.type";
import { createPeripherals } from "../create-peripherals.function";

const ALL_ON: AcademySwitches = {
  receiptPrinter: true,
  labelPrinter: true,
  cashDrawer: true,
  barcodeScanner: true,
  cardTerminal: true,
  customerDisplay: true,
};

/** Every device enabled on this desk, with the given drivers. */
const enabled = (drivers: Record<string, string> = {}) =>
  deviceConfigsSchema.parse({
    receiptPrinter: {
      enabled: true,
      driver: drivers["receiptPrinter"] ?? "memory",
      address: "tcp://10.0.0.20:9100",
    },
    labelPrinter: {
      enabled: true,
      driver: drivers["labelPrinter"] ?? "memory",
      address: "tcp://10.0.0.21:9100",
    },
    cashDrawer: { enabled: true, driver: drivers["cashDrawer"] ?? "memory" },
    barcodeScanner: { enabled: true, driver: drivers["barcodeScanner"] ?? "memory" },
    cardTerminal: { enabled: true, driver: drivers["cardTerminal"] ?? "memory" },
    customerDisplay: { enabled: true, driver: drivers["customerDisplay"] ?? "memory" },
  });

const refusedPrint = { ok: false, error: { code: "unavailable", capability: "print" } };

describe("createPeripherals", () => {
  it("switches every device off by default: an empty config and no academy switch", async () => {
    const peripherals = createPeripherals({
      platform: "memory",
      devices: deviceConfigsSchema.parse({}),
      academySwitches: {},
      provider: null,
    });
    for (const device of DEVICE_KEYS) expect(peripherals.status[device]).toBe("academy_off");
    expect(await peripherals.receiptPrinter.print({ orderId: "p", lines: [] })).toEqual(
      refusedPrint,
    );
    expect(await peripherals.cashDrawer.open()).toEqual(refusedPrint);
    expect(await peripherals.barcodeScanner.probe()).toEqual({
      ok: false,
      error: { code: "unavailable", capability: "scanner" },
    });
    expect(await peripherals.cardTerminal.status()).toEqual({
      ok: false,
      error: { code: "unavailable", capability: "card_terminal" },
    });
    expect(await peripherals.customerDisplay.probe()).toEqual({
      ok: false,
      error: { code: "unavailable", capability: "window" },
    });
    // Card payments live under the card terminal's switches: off with it, and no payment is started.
    expect(
      await peripherals.cardPayment.collect({
        orderId: "ord_1",
        amount: { amountMinor: 500, currency: "AED" },
      }),
    ).toEqual({ ok: false, error: { code: "unavailable", capability: "card_terminal" } });
    expect(await peripherals.cardPayment.supportsTapToPay()).toEqual({
      ok: false,
      error: { code: "unavailable", capability: "card_terminal" },
    });
  });

  it("builds card payments under the card terminal's switches, config and platform", async () => {
    const devices = enabled();
    const on = createPeripherals({
      platform: "memory",
      devices,
      academySwitches: { cardTerminal: true },
      provider: null,
    });
    expect(on.status.cardTerminal).toBe("on");
    expect(await on.cardPayment.supportsTapToPay()).toEqual({ ok: true, data: true });
    const academyOff = createPeripherals({
      platform: "memory",
      devices,
      academySwitches: { receiptPrinter: true },
      provider: null,
    });
    expect(await academyOff.cardPayment.connectTapToPay()).toEqual({
      ok: false,
      error: { code: "unavailable", capability: "card_terminal" },
    });
    const deviceOff = createPeripherals({
      platform: "memory",
      devices: deviceConfigsSchema.parse({ cardTerminal: { enabled: false, driver: "memory" } }),
      academySwitches: { cardTerminal: true },
      provider: null,
    });
    expect(deviceOff.status.cardTerminal).toBe("device_off");
    expect(await deviceOff.cardPayment.supportsTapToPay()).toEqual({
      ok: false,
      error: { code: "unavailable", capability: "card_terminal" },
    });
    // A native provider without a card payment driver: refused, never a fallback.
    const noDriver = createPeripherals({
      platform: "native",
      devices: enabled({ cardTerminal: "stripe_terminal" }),
      academySwitches: { cardTerminal: true },
      provider: { platform: "native" },
    });
    expect(noDriver.status.cardTerminal).toBe("no_driver");
    expect(await noDriver.cardPayment.supportsTapToPay()).toEqual({
      ok: false,
      error: { code: "unavailable", capability: "card_terminal" },
    });
  });

  it("needs the academy's Ops switch as true: false or missing is off", () => {
    const devices = enabled();
    const off = createPeripherals({
      platform: "memory",
      devices,
      academySwitches: { receiptPrinter: false },
      provider: null,
    });
    expect(off.status.receiptPrinter).toBe("academy_off");
    expect(off.status.labelPrinter).toBe("academy_off");
  });

  it("needs this desk's own switch too", () => {
    const peripherals = createPeripherals({
      platform: "memory",
      devices: deviceConfigsSchema.parse({ cashDrawer: { driver: "memory" } }),
      academySwitches: ALL_ON,
      provider: null,
    });
    expect(peripherals.status.cashDrawer).toBe("device_off");
  });

  it("builds the memory drivers on the memory platform when both switches are on", async () => {
    const peripherals = createPeripherals({
      platform: "memory",
      devices: enabled(),
      academySwitches: ALL_ON,
      provider: null,
    });
    for (const device of DEVICE_KEYS) expect(peripherals.status[device]).toBe("on");
    expect(await peripherals.receiptPrinter.print({ orderId: "pay_1", lines: ["x"] })).toEqual({
      ok: true,
      data: { printer: "memory", orderId: "pay_1" },
    });
    expect(await peripherals.cashDrawer.open()).toEqual({ ok: true, data: undefined });
  });

  it("never builds a memory driver outside the memory platform", () => {
    const platforms: readonly PeripheralsPlatform[] = ["desktop", "native", "web"];
    for (const platform of platforms) {
      const peripherals = createPeripherals({
        platform,
        devices: enabled(),
        academySwitches: ALL_ON,
        provider: null,
      });
      for (const device of DEVICE_KEYS) expect(peripherals.status[device]).toBe("wrong_platform");
    }
  });

  it("refuses a driver on a platform it does not run on (nothing but the scanner on the web)", () => {
    const web = createPeripherals({
      platform: "web",
      devices: enabled({
        receiptPrinter: "escpos",
        labelPrinter: "zpl",
        cashDrawer: "printer_kick",
        barcodeScanner: "keystroke",
        cardTerminal: "stripe_terminal",
        customerDisplay: "channel",
      }),
      academySwitches: ALL_ON,
      provider: {
        platform: "web",
        barcodeScanner: () => ({
          probe: async () => ({ ok: true, data: undefined }),
          onScan: () => () => undefined,
        }),
      },
    });
    expect(web.status).toEqual({
      receiptPrinter: "wrong_platform",
      labelPrinter: "wrong_platform",
      cashDrawer: "wrong_platform",
      barcodeScanner: "on",
      cardTerminal: "wrong_platform",
      customerDisplay: "wrong_platform",
    });
  });

  it("asks the provider for the driver with its config, and refuses when it has none", async () => {
    const asked: string[] = [];
    const printer = new MemoryReceiptPrinterDriver();
    const provider: PeripheralsProvider = {
      platform: "desktop",
      receiptPrinter: (config) => {
        asked.push(`${config.driver} ${config.address}`);
        return printer;
      },
    };
    const devices = deviceConfigsSchema.parse({
      receiptPrinter: { enabled: true, driver: "escpos", address: "tcp://10.0.0.20:9100" },
      labelPrinter: { enabled: true, driver: "zpl", address: "tcp://10.0.0.21:9100" },
    });
    const peripherals = createPeripherals({
      platform: "desktop",
      devices,
      academySwitches: ALL_ON,
      provider,
    });
    expect(asked).toEqual(["escpos tcp://10.0.0.20:9100"]);
    expect(await peripherals.receiptPrinter.print({ orderId: "pay_2", lines: ["x"] })).toEqual({
      ok: true,
      data: { printer: "memory", orderId: "pay_2" },
    });
    expect(printer.printed).toEqual([{ orderId: "pay_2", lines: ["x"] }]);
    expect(peripherals.status.receiptPrinter).toBe("on");
    expect(peripherals.status.labelPrinter).toBe("no_driver");
    expect(await peripherals.labelPrinter.probe()).toEqual(refusedPrint);
  });

  it("opens a printer_kick drawer through the desk's receipt printer on the configured pin", async () => {
    const printer = new MemoryReceiptPrinterDriver();
    const peripherals = createPeripherals({
      platform: "desktop",
      devices: deviceConfigsSchema.parse({
        receiptPrinter: { enabled: true, driver: "escpos", address: "/dev/usb/lp0" },
        cashDrawer: { enabled: true, driver: "printer_kick", pin: 5 },
      }),
      academySwitches: ALL_ON,
      provider: { platform: "desktop", receiptPrinter: (): ReceiptPrinter => printer },
    });
    expect(peripherals.status.cashDrawer).toBe("on");
    expect(await peripherals.cashDrawer.open()).toEqual({ ok: true, data: undefined });
    expect(printer.kicks).toEqual([5]);
  });

  it("never pulses the drawer through the receipt printer while the drawer is off", async () => {
    const drawerOff: readonly {
      readonly academySwitches: AcademySwitches;
      readonly drawerEnabled: boolean;
      readonly status: string;
    }[] = [
      { academySwitches: { receiptPrinter: true }, drawerEnabled: true, status: "academy_off" },
      {
        academySwitches: { receiptPrinter: true, cashDrawer: false },
        drawerEnabled: true,
        status: "academy_off",
      },
      { academySwitches: ALL_ON, drawerEnabled: false, status: "device_off" },
    ];
    for (const { academySwitches, drawerEnabled, status } of drawerOff) {
      const printer = new MemoryReceiptPrinterDriver();
      const peripherals = createPeripherals({
        platform: "desktop",
        devices: deviceConfigsSchema.parse({
          receiptPrinter: { enabled: true, driver: "escpos", address: "/dev/usb/lp0" },
          cashDrawer: { enabled: drawerEnabled, driver: "printer_kick", pin: 2 },
        }),
        academySwitches,
        provider: { platform: "desktop", receiptPrinter: (): ReceiptPrinter => printer },
      });
      expect(peripherals.status.receiptPrinter).toBe("on");
      expect(peripherals.status.cashDrawer).toBe(status);
      expect(await peripherals.cashDrawer.open()).toEqual(refusedPrint);
      expect(await peripherals.receiptPrinter.kickDrawer(2)).toEqual(refusedPrint);
      expect(await peripherals.receiptPrinter.kickDrawer(5)).toEqual(refusedPrint);
      expect(printer.kicks).toEqual([]);
      expect(await peripherals.receiptPrinter.probe()).toEqual({ ok: true, data: undefined });
    }
  });

  it("opens the drawer only through cashDrawer, never through the receipt printer it hands out", async () => {
    const printer = new MemoryReceiptPrinterDriver();
    const peripherals = createPeripherals({
      platform: "desktop",
      devices: deviceConfigsSchema.parse({
        receiptPrinter: { enabled: true, driver: "escpos", address: "/dev/usb/lp0" },
        cashDrawer: { enabled: true, driver: "printer_kick", pin: 2 },
      }),
      academySwitches: ALL_ON,
      provider: { platform: "desktop", receiptPrinter: (): ReceiptPrinter => printer },
    });
    expect(await peripherals.receiptPrinter.kickDrawer(5)).toEqual(refusedPrint);
    expect(printer.kicks).toEqual([]);
    expect(await peripherals.cashDrawer.open()).toEqual({ ok: true, data: undefined });
    expect(printer.kicks).toEqual([2]);
  });

  it("keeps a printer_kick drawer shut when the receipt printer is not on", async () => {
    const peripherals = createPeripherals({
      platform: "desktop",
      devices: deviceConfigsSchema.parse({
        receiptPrinter: { enabled: false, driver: "escpos", address: "/dev/usb/lp0" },
        cashDrawer: { enabled: true, driver: "printer_kick" },
      }),
      academySwitches: ALL_ON,
      provider: { platform: "desktop", receiptPrinter: () => new MemoryReceiptPrinterDriver() },
    });
    expect(peripherals.status.receiptPrinter).toBe("device_off");
    expect(peripherals.status.cashDrawer).toBe("needs_receipt_printer");
    expect(await peripherals.cashDrawer.open()).toEqual(refusedPrint);
  });

  it("refuses a provider for another platform as a programming error", () => {
    expect(() =>
      createPeripherals({
        platform: "native",
        devices: deviceConfigsSchema.parse({}),
        academySwitches: {},
        provider: { platform: "desktop" },
      }),
    ).toThrow(TypeError);
    expect(() =>
      createPeripherals({
        platform: "memory",
        devices: deviceConfigsSchema.parse({}),
        academySwitches: {},
        provider: { platform: "native" },
      }),
    ).toThrow(TypeError);
  });

  it("answers a frozen status", () => {
    const peripherals = createPeripherals({
      platform: "memory",
      devices: deviceConfigsSchema.parse({}),
      academySwitches: {},
      provider: null,
    });
    expect(Object.isFrozen(peripherals.status)).toBe(true);
  });
});
