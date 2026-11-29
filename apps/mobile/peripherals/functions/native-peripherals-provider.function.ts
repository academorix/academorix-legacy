/**
 * Purpose: `nativePeripheralsProvider(modules)`, the native platform's `PeripheralsProvider` for `createPeripherals`:
 *          the receipt printer (Epson and Star over TCP, the Sunmi and PAX built-in printers) and the Sunmi and PAX
 *          built-in cash drawers, each through its desk Expo module.
 * Boundary: builds drivers only; `createPeripherals` decides whether a device is on (the academy's Ops switch, the
 *           desk's own setting, the platform). A drawer on an Epson or Star printer is the core `printer_kick` driver
 *           through this receipt printer. No scanner driver: the camera QR scanner (`components/safety/qr-scanner.tsx`,
 *           expo-camera) stays as it is. The card terminal and its payments (wave h5) are the Stripe Terminal drivers
 *           over the `DeskCardTerminal` module, given our server and the phone's permission prompts; without them they
 *           stay `no_driver`. No label printer (Stackra has none for phones) and no customer display (copied after h4).
 * Runtime: isomorphic
 * Governing contract: ACA-2792 waves h4 and h5 (wire the drivers behind the native side of the h1 platform factory).
 */
import type { PeripheralsProvider } from "@academorix/peripherals";

import { StripeTerminalCardPaymentDriver } from "../../modules/card-terminal/src/drivers/stripe-terminal-card-payment.driver";
import { StripeTerminalCardTerminalDriver } from "../../modules/card-terminal/src/drivers/stripe-terminal-card-terminal.driver";
import { VendorCashDrawerDriver } from "../../modules/cash-drawer/src/drivers/vendor-cash-drawer.driver";
import { VendorReceiptPrinterDriver } from "../../modules/receipt-printer/src/drivers/vendor-receipt-printer.driver";
import type { DeskNativeModules } from "../types/desk-native-modules.type";
import type { DeskTerminalWiring } from "../types/desk-terminal-wiring.type";

/**
 * The phone and tablet drivers.
 *
 * @example
 * createPeripherals({ platform: "native", devices, academySwitches, provider: nativePeripheralsProvider(loadNativeModules()) });
 */
export function nativePeripheralsProvider(
  modules: DeskNativeModules,
  terminal: DeskTerminalWiring | null = null,
): PeripheralsProvider {
  const base: PeripheralsProvider = {
    platform: "native",
    receiptPrinter: (config) => new VendorReceiptPrinterDriver(config, modules.receiptPrinter),
    cashDrawer: (config) => new VendorCashDrawerDriver(config, modules.cashDrawer),
  };
  if (terminal === null) return base;
  const module = modules.cardTerminal ?? null;
  return {
    ...base,
    cardTerminal: (config) =>
      new StripeTerminalCardTerminalDriver(config, module, terminal.server, terminal.permissions),
    cardPayment: (config) =>
      new StripeTerminalCardPaymentDriver(config, module, terminal.server, terminal.permissions),
  };
}
