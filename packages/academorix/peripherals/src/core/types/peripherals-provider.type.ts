/**
 * Purpose: `PeripheralsProvider`, the seam a platform plugs its drivers into: the desktop provider (wave h2: renderer
 *          clients of the local Bridge, the drivers themselves in Electron main) and the native provider (wave h4: the
 *          Expo modules). Each method builds that platform's driver for an enabled device from its zod config.
 * Boundary: a type only. A method may be missing: that platform has no driver for the device yet, and the port
 *           refuses (`no_driver`; the gap is an STA issue, not a one-off). The memory drivers and the `printer_kick`
 *           drawer need no provider. A provider never sees the academy's switches: the factory has decided by then.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (one factory; drivers only behind the bridge or in native modules).
 */
import type { BarcodeScanner } from "../../contracts/ports/barcode-scanner.port";
import type { CardPayment } from "../../contracts/ports/card-payment.port";
import type { CardTerminal } from "../../contracts/ports/card-terminal.port";
import type { CashDrawer } from "../../contracts/ports/cash-drawer.port";
import type { CustomerDisplay } from "../../contracts/ports/customer-display.port";
import type { LabelPrinter } from "../../contracts/ports/label-printer.port";
import type { ReceiptPrinter } from "../../contracts/ports/receipt-printer.port";
import type { DeviceConfigs } from "./device-configs.type";
import type { PeripheralsPlatform } from "./peripherals-platform.type";

/** A platform's drivers. */
export interface PeripheralsProvider {
  /** The platform these drivers run on. */
  readonly platform: Exclude<PeripheralsPlatform, "memory">;
  receiptPrinter?(config: DeviceConfigs["receiptPrinter"]): ReceiptPrinter;
  labelPrinter?(config: DeviceConfigs["labelPrinter"]): LabelPrinter;
  cashDrawer?(config: DeviceConfigs["cashDrawer"]): CashDrawer;
  barcodeScanner?(config: DeviceConfigs["barcodeScanner"]): BarcodeScanner;
  cardTerminal?(config: DeviceConfigs["cardTerminal"]): CardTerminal;
  /** The card terminal's payments (wave h5), built under the card terminal's switches and config. */
  cardPayment?(config: DeviceConfigs["cardTerminal"]): CardPayment;
  customerDisplay?(config: DeviceConfigs["customerDisplay"]): CustomerDisplay;
}
