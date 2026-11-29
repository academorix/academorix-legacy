// Academorix file contract:
// Purpose: `desktopPeripheralsProvider`, the desktop platform's drivers for `createPeripherals`: the ESC/POS receipt
//          printer, the ZPL label printer and the keyboard-wedge scanner, all in Electron main. The cash drawer is the
//          core's printer kick through this receipt printer.
// Boundary: builds drivers only; `createPeripherals` decides whether a device is on (the academy's Ops switch, the
//           desk's own setting, the platform). No card terminal on the desktop (wave h5 is phones), and no customer
//           display driver yet: Stackra has none for the desktop, and the STA issue for one is not filed yet (reported
//           as a blocker of ACA-2792), so both stay `no_driver`.
// Runtime: Electron main process.
// Governing contract: ACA-2792; @academorix/peripherals README "The factory".

import type { PeripheralsProvider } from "@academorix/peripherals";

import { EscposReceiptPrinterDriver } from "../drivers/escpos-receipt-printer.driver.ts";
import { HidBarcodeScannerDriver } from "../drivers/hid-barcode-scanner.driver.ts";
import { ZplLabelPrinterDriver } from "../drivers/zpl-label-printer.driver.ts";
import type { Clock, KeySource } from "../types/key-input.type.ts";
import type { PrinterIo } from "../types/printer-io.type.ts";

/** What the desktop drivers run on. */
export interface DesktopProviderDeps {
  readonly io: PrinterIo;
  readonly keys: KeySource;
  readonly now: Clock;
}

/**
 * The desktop drivers.
 *
 * @example
 * createPeripherals({ platform: "desktop", devices, academySwitches, provider: desktopPeripheralsProvider({ io, keys, now }) });
 */
export function desktopPeripheralsProvider(deps: DesktopProviderDeps): PeripheralsProvider {
  return {
    platform: "desktop",
    receiptPrinter: (config) => new EscposReceiptPrinterDriver(config, deps.io),
    labelPrinter: (config) => new ZplLabelPrinterDriver(config, deps.io),
    barcodeScanner: (config) => new HidBarcodeScannerDriver(config, deps.keys, deps.now),
  };
}
