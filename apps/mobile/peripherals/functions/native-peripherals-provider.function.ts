/**
 * Purpose: `nativePeripheralsProvider(modules)`, the native platform's `PeripheralsProvider` for `createPeripherals`:
 *          the receipt printer (Epson and Star over TCP, the Sunmi and PAX built-in printers) and the Sunmi and PAX
 *          built-in cash drawers, each through its desk Expo module.
 * Boundary: builds drivers only; `createPeripherals` decides whether a device is on (the academy's Ops switch, the
 *           desk's own setting, the platform). A drawer on an Epson or Star printer is the core `printer_kick` driver
 *           through this receipt printer. No scanner driver: the camera QR scanner (`components/safety/qr-scanner.tsx`,
 *           expo-camera) stays as it is. No label printer (Stackra has none for phones), no customer display (copied
 *           after h4) and no card terminal (wave h5): those stay `no_driver`.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4 (wire the drivers behind the native side of the h1 platform factory).
 */
import type { PeripheralsProvider } from "@academorix/peripherals";

import { VendorCashDrawerDriver } from "../../modules/cash-drawer/src/drivers/vendor-cash-drawer.driver";
import { VendorReceiptPrinterDriver } from "../../modules/receipt-printer/src/drivers/vendor-receipt-printer.driver";
import type { DeskNativeModules } from "../types/desk-native-modules.type";

/**
 * The phone and tablet drivers.
 *
 * @example
 * createPeripherals({ platform: "native", devices, academySwitches, provider: nativePeripheralsProvider(loadNativeModules()) });
 */
export function nativePeripheralsProvider(modules: DeskNativeModules): PeripheralsProvider {
  return {
    platform: "native",
    receiptPrinter: (config) => new VendorReceiptPrinterDriver(config, modules.receiptPrinter),
    cashDrawer: (config) => new VendorCashDrawerDriver(config, modules.cashDrawer),
  };
}
