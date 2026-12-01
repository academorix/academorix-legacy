/**
 * Purpose: the shared port test of @academorix/peripherals (`portContractCases`) on the native side of the platform
 *          factory: the receipt printer of each vendor family and the Sunmi and PAX drawers as the native provider
 *          builds them over stand-in desk modules, the `printer_kick` drawer as `createPeripherals` builds it on a
 *          phone, and a desk whose drawer is off never opening it, not even through the receipt printer it hands out.
 * Boundary: test only; recording stand-in modules, no device.
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h4 (the shared port test passing for the native factory).
 */
import {
  cashDrawerConfigSchema,
  receiptPrinterConfigSchema,
  type CashDrawer,
  type ReceiptPrinter,
} from "@academorix/peripherals";
import { portContractCases, type PortContractHarness } from "@academorix/peripherals/testing";
import { describe, expect, it } from "vitest";

import { CASH_DRAWER_STATUS } from "../../modules/cash-drawer/src/__tests__/cash-drawer-sdk.fixture";
import { RECEIPT_PRINTER_STATUS } from "../../modules/receipt-printer/src/__tests__/receipt-printer-sdk.fixture";
import { createMobilePeripherals } from "../functions/create-mobile-peripherals.function";
import { nativePeripheralsProvider } from "../functions/native-peripherals-provider.function";
import { deskModules, deskSettings, unreachableDeskModules } from "./desk-modules.fixture";

/** The provider's receipt printer driver for `config`. */
function providerPrinter(
  modules: ReturnType<typeof deskModules> | null,
  config: unknown,
): ReceiptPrinter {
  const make = nativePeripheralsProvider({
    receiptPrinter: modules?.receiptPrinter ?? null,
    cashDrawer: modules?.cashDrawer ?? null,
  }).receiptPrinter;
  if (make === undefined) throw new Error("the native provider has no receipt printer driver");
  return make(receiptPrinterConfigSchema.parse(config));
}

/** The provider's cash drawer driver for `config`. */
function providerDrawer(
  modules: ReturnType<typeof deskModules> | null,
  config: unknown,
): CashDrawer {
  const make = nativePeripheralsProvider({
    receiptPrinter: modules?.receiptPrinter ?? null,
    cashDrawer: modules?.cashDrawer ?? null,
  }).cashDrawer;
  if (make === undefined) throw new Error("the native provider has no cash drawer driver");
  return make(cashDrawerConfigSchema.parse(config));
}

/** Runs every case of `harness` as its own test. */
function runCases(harness: PortContractHarness): void {
  it.each(portContractCases(harness))("$name", async ({ run }) => {
    await expect(run()).resolves.toBeUndefined();
  });
}

describe("the native receipt printers (the shared port test)", () => {
  const printers: ReadonlyArray<readonly ["epson" | "star" | "sunmi" | "pax", string]> = [
    ["epson", "tcp://10.0.0.20:9100"],
    ["star", "tcp://192.168.1.20:9100"],
    ["sunmi", ""],
    ["pax", ""],
  ];
  for (const [vendor, address] of printers)
    describe(`the ${vendor} family`, () => {
      const config = { enabled: true, driver: vendor, address, paperWidthDots: 576 };
      const status = RECEIPT_PRINTER_STATUS[vendor];
      runCases({
        receiptPrinter: {
          make: () => providerPrinter(deskModules(status.ready, 0), config),
          makeAbsent: () => providerPrinter(unreachableDeskModules(), config),
        },
      });
      runCases({
        receiptPrinter: {
          make: () => providerPrinter(deskModules(status.ready, 0), config),
          makeAbsent: () => providerPrinter(null, config),
        },
      });
    });
});

describe("the native cash drawers (the shared port test)", () => {
  const families: ReadonlyArray<"sunmi" | "pax"> = ["sunmi", "pax"];
  for (const vendor of families)
    describe(`the ${vendor} family`, () => {
      const config = { enabled: true, driver: vendor, pin: 2 };
      const status = CASH_DRAWER_STATUS[vendor];
      runCases({
        cashDrawer: {
          make: () => providerDrawer(deskModules(0, status.ready), config),
          makeAbsent: () => providerDrawer(deskModules(0, status.fault), config),
        },
      });
      runCases({
        cashDrawer: {
          make: () => providerDrawer(deskModules(0, status.ready), config),
          makeAbsent: () => providerDrawer(unreachableDeskModules(), config),
        },
      });
    });

  describe("printer_kick through a Star printer, as the factory builds it on a phone", () => {
    const ready = RECEIPT_PRINTER_STATUS.star.ready;
    runCases({
      cashDrawer: {
        make: () =>
          createMobilePeripherals({
            academySwitches: { receiptPrinter: true, cashDrawer: true },
            savedDevices: deskSettings({ printer: true, drawer: true }),
            modules: deskModules(ready, 0),
          }).cashDrawer,
        makeAbsent: () =>
          createMobilePeripherals({
            academySwitches: { receiptPrinter: true, cashDrawer: true },
            savedDevices: deskSettings({ printer: true, drawer: true }),
            modules: { receiptPrinter: null, cashDrawer: null },
          }).cashDrawer,
      },
      desk: {
        makeDrawerOff: () =>
          createMobilePeripherals({
            academySwitches: { receiptPrinter: true, cashDrawer: false },
            savedDevices: deskSettings({ printer: true, drawer: true }),
            modules: deskModules(ready, 0),
          }),
      },
    });
  });

  describe("a Sunmi terminal whose drawer the desk switched off", () => {
    runCases({
      desk: {
        makeDrawerOff: () =>
          createMobilePeripherals({
            academySwitches: { receiptPrinter: true, cashDrawer: true },
            savedDevices: deskSettings({
              printer: true,
              drawer: false,
              printerDriver: "sunmi",
              drawerDriver: "sunmi",
            }),
            modules: deskModules(
              RECEIPT_PRINTER_STATUS.sunmi.ready,
              CASH_DRAWER_STATUS.sunmi.ready,
            ),
          }),
      },
    });
  });
});
